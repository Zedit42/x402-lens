# SDK reconciliation notes

Source of truth: `@x402/stellar` and `@x402/core`, both pinned to **2.34.0**
(`latest` at the time of writing). Every claim below was read out of the
installed package, not from documentation or from memory. Where our model and
the SDK disagree, the SDK wins and the disagreement is recorded here.

Line numbers refer to 2.34.0 and will drift with a version bump. The quotes are
the stable part.

---

## 1. Trustline and balance collapse into one verify code

`@x402/stellar/dist/cjs/exact/facilitator/index.js`, in `_verify`:

```js
const simResponse = await server.simulateTransaction(transaction);
if (!Api.isSimulationSuccess(simResponse)) {
  const errorMsg = simResponse.error ? `: ${simResponse.error}` : "";
  console.error("Simulation error:", errorMsg);            // line ~516, stderr only
  return {
    response: invalidVerifyResponse(
      "invalid_exact_stellar_payload_simulation_failed",   // line ~519
      fromAddress
    )
  };
}
```

A missing trustline (exception RESULT codes) and an insufficient balance inside a
SEP-41 transfer simulation both fail simulation, so both produce the identical
`invalid_exact_stellar_payload_simulation_failed`. The only distinguishing text
is `simResponse.error`, which goes to the facilitator's **stderr** and is not in
the response body. A client therefore cannot tell the two apart from the reply.

**Consequence for the lens.** The distinction has to come from our own probe:
read the account, check the trustline for the requested asset, then compare the
asset balance to the requested amount. `Evidence.simulationError` keeps the
string when we run our own simulation; `cause` is derived from the ledger reads,
never from the facilitator's reason.

---

## 2. The official client throws before signing

`@x402/stellar/dist/cjs/exact/client/index.js`, `handleSimulationResult`:

```js
const TRUSTLINE_MISSING_MESSAGE = "trustline entry is missing for account";
const INSUFFICIENT_BALANCE_MESSAGE = "resulting balance is not within the allowed range";
...
const trustlineAccount = diagnosticArgs?.[1];
if (typeof trustlineAccount === "string" &&
    (trustlineAccount === context.payer || trustlineAccount === context.payee)) {
  throw new TrustlineMissingError(trustlineAccount, context.asset, rawError);
}
const balanceArgs = getDiagnosticErrorArgs(simulation, INSUFFICIENT_BALANCE_MESSAGE);
const account = getInsufficientBalanceAccount(balanceArgs, context);
if (account) {
  throw new InsufficientBalanceError(account, context.asset, rawError);
}
```

Called from `createPaymentPayload` at two points:

```js
const tx = await contract.AssembledTransaction.build({ ... });
handleSimulationResult(tx.simulation, simulationContext);   // line 305
await tx.signAuthEntries({ ... });                           // line 312
await tx.simulate();                                         // line 319
handleSimulationResult(tx.simulation, simulationContext);   // line 320
```

The first call is before signing. **The second is after `signAuthEntries`** — a
signed authorization entry already exists by the time it can throw. Neither
throw reaches the facilitator, so no transaction is broadcast and there is no
reply to diagnose, only an exception. But a client exception is not proof that
nothing was signed, and this repository never claims it is.

Both classes carry `account` and `asset`; both extend `SimulationFailedError`,
which carries the raw string as `cause`. Exported from the package root as
`TrustlineMissingError` and `InsufficientBalanceError` (verified:
`Object.keys(require('@x402/stellar'))` includes both).

**Note the payee branch.** The trustline check accepts
`trustlineAccount === context.payer || trustlineAccount === context.payee`,
so the account missing the trustline may be the recipient, not the sender. And
`getInsufficientBalanceAccount` returns `context.payer` only. Hence a client
exception cannot be attributed to a role by the error class alone — the role is
`payee` when the reported account equals the payment's `payTo`, otherwise
`payer`. That is why `diagnose()` accepts a `ClientExceptionInput` and why
`Evidence` carries both `account` and `accountRole`.

---

## 3. `settlement_pending` exists in core, not in the Stellar facilitator

`@x402/core/dist/cjs/server/index.js`:

```js
var SETTLEMENT_PENDING_REASON = "settlement_pending";           // line ~1016
function isRetryableSettlementPendingResult(result) {
  return !result.success && result.errorReason === SETTLEMENT_PENDING_REASON
    && !!result.transaction;                                  // line ~2520
}
```

and `settleWithPendingRetry` calls `facilitatorClient.settle` **once**, then
retries **at most once** when that condition holds. There is no backoff and no
loop.

`grep -c settlement_pending` over `@x402/stellar/dist/cjs/exact/{facilitator,
client,server}/index.js` returns **0**. The Stellar facilitator never emits it.

What the Stellar facilitator emits instead, in `settle`:

```js
const confirmResult = await this.pollForTransaction(server, txHash, maxPollAttempts);
if (!confirmResult.success) {
  return { ..., transaction: txHash,
           errorReason: "settle_exact_stellar_transaction_failed" };
}
```

and `pollForTransaction` returns `{ success: false }` on **two different
conditions** — `txResult.status === "FAILED"` and exhausting the poll budget
(`for (let i = 0; i < maxPollAttempts; i++)` then `return { success: false }` at
the end). A transaction that is merely still pending, and a transaction the
ledger rejected, arrive as the same reply, both with the hash set. The catch
block does the same for `unexpected_settle_error` with `transaction: txHash || ""`.

**Rule adopted.** When `transaction` is non-empty, the code is not trusted.
The lens reads the hash from the ledger (`readTransaction`) and sets the outcome
from that: `success` → `ok`, `failed` → `failed`, still unresolved →
`pending` with `retryable: false`. `outcome: "failed"` and `retryable: true` are
never set while a broadcast hash is unresolved, because either would invite a
second payment for a debt that may already be paid. This applies to
`settle_exact_stellar_transaction_failed` and `unexpected_settle_error` alike.

---

## 4. TRY_AGAIN_LATER is the retryable submission shape

`@x402/stellar/dist/cjs/exact/facilitator/index.js`, in `settle`:

```js
const sendResult = await server.sendTransaction(txToSubmit);
if (sendResult.status !== "PENDING") {
  const isRetryable = sendResult.status === "TRY_AGAIN_LATER";      // line ~379
  const errorResultCode = sendResult.errorResult?.result.type;
  return {
    success: false,
    transaction: "",
    errorReason: isRetryable
      ? "settle_exact_stellar_transaction_submission_retryable"
      : "settle_exact_stellar_transaction_submission_failed",      // line ~385
    errorMessage: `Soroban RPC sendTransaction returned status ${sendResult.status}...`,
    payer,
    extra: { rpcStatus: sendResult.status, retryable: isRetryable,
             latestLedger: sendResult.latestLedger, ... }
  };
}
```

`settle_exact_stellar_transaction_submission_retryable` means exactly
`sendResult.status === "TRY_AGAIN_LATER"`, and `extra.retryable` is set to the
same boolean. `transaction` is `""` here because nothing was broadcast, so this
is a safe retry: no hash, nothing in flight.

**Rule adopted.** Read `extra.retryable` when present; it is the facilitator's
own answer for this shape. Fall back to the code mapping only when `extra` is
absent.

---

## 5. Facilitator codes we do not recognise

`ExactStellarScheme` is the only Stellar facilitator in the package. A
different implementation (for example OpenZeppelin's own facilitator build,
which this repository does not vendor) can return reason strings that are not
in the list below. Every code observed in 2.34.0:

```
invalid_x402_version
unsupported_scheme
network_mismatch
invalid_network
invalid_exact_stellar_payload_malformed
invalid_exact_stellar_payload_wrong_operation
invalid_exact_stellar_payload_unsafe_tx_or_op_source
invalid_exact_stellar_payload_facilitator_is_payer
invalid_exact_stellar_payload_wrong_recipient
invalid_exact_stellar_payload_wrong_asset
invalid_exact_stellar_payload_wrong_function_name
invalid_exact_stellar_payload_wrong_amount
invalid_exact_stellar_payload_simulation_failed
invalid_exact_stellar_payload_fee_exceeds_maximum
invalid_exact_stellar_payload_facilitator_in_auth
invalid_exact_stellar_payload_has_subinvocations
invalid_exact_stellar_payload_multiple_transfers
invalid_exact_stellar_payload_no_auth_entries
invalid_exact_stellar_payload_no_transfer_events
invalid_exact_stellar_payload_event_missing_contract_id
invalid_exact_stellar_payload_event_not_transfer
invalid_exact_stellar_payload_event_wrong_asset
invalid_exact_stellar_payload_event_wrong_from
invalid_exact_stellar_payload_event_wrong_to
invalid_exact_stellar_payload_event_wrong_amount
invalid_exact_stellar_payload_unsupported_credential_type
invalid_exact_stellar_payload_missing_payer_signature
invalid_exact_stellar_payload_unexpected_pending_signatures
invalid_exact_stellar_signature_expiration_too_far
settle_exact_stellar_signer_selection_failed
settle_exact_stellar_transaction_signing_failed
settle_exact_stellar_fee_bump_signing_failed
settle_exact_stellar_transaction_submission_failed
settle_exact_stellar_transaction_submission_retryable
settle_exact_stellar_transaction_failed
unexpected_settle_error
unexpected_verify_error
verification_failed
```

**Rule adopted.** A code not in this list maps to `cause: "unknown"` and is kept
verbatim in `Evidence.facilitatorReason`. The lens never guesses a specific cause
from a code it does not know. Likewise a `verify` reply with `isValid: false`
maps through the same table on `invalidReason`, and falls back to
`facilitator_rejected` only when the code is recognised as ordinary but
unclassified.

---

## 6. `x402_pay` conflicts with the read-only constraint

The spec says both of these:

> §3: **Read-only.** The tool never signs, never submits a transaction, never
> funds an account, never creates a trustline, never holds or reads a private
> key. Not even on testnet.

> §11: `x402_pay` — attempt a payment through the lens. Returns the resource plus
> a `Diagnosis`.

§11's `x402_pay` cannot be implemented without signing: `createPaymentPayload`
in `@x402/stellar` calls `this.signer.signAuthEntry` and the signer is by
construction a signing key. There is no path in the SDK that produces a payload
without a signer. So §11 describes an operation §3 forbids, and there is no third
reading that satisfies both.

**Resolution.** The tool does not sign. The MCP surface exposes
`x402_submit`, which takes a payload that was signed **outside** the lens and
forwards it to the facilitator, then diagnoses the reply. The lens never sees a
key and never signs an auth entry. This is the reading that satisfies §3, the
section the spec marks non-negotiable. The `x402_pay` name is not used.

Testnet signing for `examples/broken` lives in a separate script outside `core`
and `mcp`, so neither library imports a signer. This trade-off is recorded in
the README under "Where we differ from the spec".

---

## 7. Two successes the spec's fifteen causes cannot name

`BUILD_SPEC.md` §5 closes `Cause` at fifteen members and makes it non-nullable.
Two situations the tool must report have no member there — and neither of them
is a failure reason, so neither belongs in a set of failure reasons:

- **The payment succeeded.** `outcome: "ok"`, `cause: null`. The closed set
  stays exactly the spec's fifteen; no synthetic member is invented to fill the
  field.
- **The ledger recorded success while the facilitator reported failure.** This
  is a reconciliation result, not a cause: `outcome: "ok"`, `cause: null`, and
  `evidence.facilitatorContradictedLedger: true` with the raw code still in
  `evidence.facilitatorReason`. The sentence that accompanies it lives in
  `LEDGER_SUCCESS_OVERRIDE_CONDITION`, a constant rather than a cause-table row,
  because the cause table has one row per member of the closed set.

An earlier draft added `settled_but_reported_failed` and `none` to the union.
Both are gone: the contract this package publishes is the spec's set, so an MCP
consumer never sees a cause the spec does not name.

## 8. `retryable` means "a new payment, not a resubmission" — a deliberate
deviation from BUILD_SPEC.md:133

The spec says, in the retryable bullets at `BUILD_SPEC.md:133`:

> - `settlement_pending` is retryable. Wait and re-check.

and repeats it in the taxonomy at `BUILD_SPEC.md:165`:

> | `errorReason: settlement_pending`, hash present | `settlement_pending` | yes |

**This repository reports `outcome: "settlement_pending"` with `retryable: false`
instead. That is a deliberate deviation from the spec, not an oversight.**

The reason: `retryable` is the field an agent branches on to decide "try again",
and an agent that reads `true` while a broadcast hash is unresolved will issue a
*new* payment next to one that may already have settled. That is the one
unrecoverable mistake this tool exists to prevent. Two different operations were
being described by one field:

- resubmitting the **same signed payload**, which is what "wait and re-check"
  means when a hash is in flight, and which the lens does not do at all
  (`x402_submit` never retries automatically);
- issuing a **new payment**, a new payload and a new signature, which is the
  decision an agent is actually making when it reads a `Diagnosis`.

`retryable` answers only the second question.

**Where the spec's information is preserved instead.** The "wait and re-check"
instruction is not dropped, it is moved to `condition`, which for this cause
reads: *"The ledger has not yet settled a final state for transaction
`{hash}`, so the outcome is unknown until that hash resolves."* The wait-and-
check step is also visible as `outcome: "settlement_pending"`, which the explorer
renders distinctly (`BUILD_SPEC.md:179`).

**Enforced by construction, not by convention.** `resolveRetryable()` is the
single place the value is decided; it takes the table's suggestion and can only
lower it. Two invariants are asserted over the full input cross-product by
`packages/core/test/invariants.test.ts`: a `settlement_pending` outcome implies
`retryable === false`, and a present unresolved hash implies
`retryable === false`.

`settle_exact_stellar_transaction_submission_retryable` is the one place where
the SDK hands back a transient refusal with `transaction: ""` — nothing is in
flight — so `retryable` is read from `extra.retryable`, as the SDK sets it.

## 9. `spend_cap_exceeded` has no signature in `@x402/stellar` 2.34.0 — it lives in `@x402/core`

`grep -c spend` over the installed `@x402/stellar` is **0**, and that package
exports exactly three error classes (`SimulationFailedError`,
`TrustlineMissingError`, `InsufficientBalanceError`). Nothing in the Stellar
package emits a spend-cap rejection.

The refusal exists one layer up, in `@x402/core`'s client-side spend controls:

- `dist/cjs/client/index.js:672` (throw at 671) — the `allowedAssets` filter:
  `All payment requirements were rejected by spendControls: only default assets
  or entries in spendControls.allowedAssets are allowed. …`
- `:717` (throw at 716) — a per-asset atomic cap:
  `All payment requirements were rejected by spendControls.allowedAssets
  maxAmountPerPayment. Raise the per-asset cap, …`
- `:721` (throw at 720) — the top-level USD cap:
  `All payment requirements were rejected by spendControls.maxAmountPerPayment
  (…). Raise maxAmountPerPayment, …`

All three are plain `Error` — the module declares no error class at all
(`grep -n "class .*Error"` over `@x402/core/dist/cjs/client/index.js` → 0), so
`name === "Error"` and the message is the only discriminator. The throw happens
while requirements are being filtered, before `createPaymentPayload`, so it is
a client exception in the sense of §2: no facilitator request is ever made.

The cause is therefore reachable after all, and §9's earlier "no rule maps to
it" is superseded. See §13 for the mapping and its version-bound text match.

## 10. The third outcome is spelled `settlement_pending`, not `pending`

`BUILD_SPEC.md:79` sketches the type as
`export type Outcome = "ok" | "failed" | "pending";`. The prose at
`BUILD_SPEC.md:179` names the same state differently:

> **Three outcomes, not two.** Success, failure, and `settlement_pending` where
> `errorReason` is set **and** a transaction hash is present.

The code uses `settlement_pending`, so that one state has one name across
`Outcome` and `Cause` and a consumer can compare `outcome` with `cause` without
a translation table. Both literals come from the spec; only the shorter one is
dropped. A test asserts `OUTCOMES` contains `settlement_pending` and does not
contain `pending`.

## 11. `submission_retryable` maps to `facilitator_unreachable` — our choice, not the spec's

`settle_exact_stellar_transaction_submission_retryable` means Soroban RPC
answered `TRY_AGAIN_LATER` (§4 above). `BUILD_SPEC.md` §5's closed set has **no
member** for that: the nearest members are `facilitator_rejected` and
`facilitator_unreachable`, and the spec's taxonomy row at `BUILD_SPEC.md:162`
reads "Facilitator timed out or connection refused | `facilitator_unreachable` |
yes".

**The mapping in `CODE_TO_CAUSE` is ours, not the spec's and not the SDK's.**
`facilitator_unreachable` was chosen because the submission was not accepted and
did not become a fact about the accounts — the shape the spec calls retryable.
It is the table's value, so rule 3 in `diagnose.ts` assigns no cause of its own;
that rule only decides `retryable`, from the facilitator's `extra.retryable`
flag, and only in the direction of the table (it can keep a true suggestion true
or pull it down, never raise it).

The raw string is never lost: `evidence.facilitatorReason` carries
`settle_exact_stellar_transaction_submission_retryable` verbatim, and
`evidence.facilitatorExtra` carries `rpcStatus` and `retryable`.

## 12. `auth_entry_expired` has no signature in 2.34.0 either

The cause is in the spec's closed set and the taxonomy table calls it retryable
(`BUILD_SPEC.md:160` — "Auth entry ledger bound already passed |
`auth_entry_expired` | yes, after re-signing"), so it keeps its row and its
`retryable: true`. Nothing in `@x402/stellar` 2.34.0 emits a reason string that
maps to it, so no fixture can reach it. `packages/core/test/diagnose.test.ts`
records that as an assertion rather than inventing a code.

Checked, not assumed:

- `grep -rn "expired" @x402/stellar/dist/cjs` → **0** matches.
- `grep -rn "auth_entry" @x402/stellar/dist/cjs` → **0** matches.
- The only signature-expiration check is an **upper** bound, not a lower one:
  `exact/facilitator/index.js:708` returns
  `invalid_exact_stellar_signature_expiration_too_far` when
  `expirationLedger > maxLedger + SIGNATURE_EXPIRATION_LEDGER_TOLERANCE`
  (`:183`, tolerance `2`). A ledger bound already in the past is not rejected
  by any branch.
- `gatherAuthEntrySignatureStatus` (`:59`) inspects whether an entry is `scvVoid`,
  not its ledger bound.
- Client side, `handleSimulationResult` (`exact/client/index.js:141`, called at
  `:305` and `:320`) type-casts
  only the two trustline/balance messages; every other simulation failure becomes
  `SimulationFailedError` (`dist/cjs/index.js:120`).

**Candidate path, not opened:** the facilitator does return a settlement window
(`firstValidLedger` / `lastValidLedger` / `currentLedger`), and the lens carries
it as `Exchange.settlementWindow` (`packages/core/src/types.ts:422`) without
reading it anywhere. A `lastValidLedger < currentLedger` comparison would be the
one way to reach this cause from data we have. No rule reads those fields and
no test claims the cause from them — recorded here so a later turn can decide
whether to open it.

---

## 13. Client exceptions: two typed names, then one version-bound text match

`@x402/stellar` 2.34.0 types exactly two throws the lens cares about:
`TrustlineMissingError` and `InsufficientBalanceError`
(`dist/cjs/index.js:132` and `:148`, both extending `SimulationFailedError` at
`:120`). Both are matched by `name`, and both are raised by
`handleSimulationResult` inside `createPaymentPayload`
(`exact/client/index.js:305` and `:320`) — before signing.

Everything else the client can refuse arrives as an untyped `Error`, so the
only discriminator left is text. `packages/core/src/client-errors.ts` therefore
copies one string, verbatim, with its line provenance:

```
SPEND_CONTROLS_PREFIX = "All payment requirements were rejected by spendControls"
```

**This is a deviation, and it is version-bound.** `BUILD_SPEC.md` §6's row for
`spend_cap_exceeded` describes "Smart account rejected an over-cap transfer",
which is an on-chain refusal; what we can actually observe in 2.34.0 is the
client refusing a requirement before any transaction exists. The two are the
same user-visible outcome (an amount above a cap that the client will not
spend) and they are reported under the same cause, with the honest condition
text ("the payment amount is above the spending cap enforced for {asset}, so
the transfer is refused before any authorization is produced").

If a future `@x402/core` rewords that sentence the match stops, and the
exception falls through to `unknown` with `name` and `message` preserved in
`evidence.clientExceptionName` / `clientExceptionMessage`. That is the safe
direction: no account-level cause is asserted from a message nobody recognised.
`packages/core/test/diagnose.test.ts` pins both directions — a spend-controls
message maps to `spend_cap_exceeded`, and a regression test asserts that no
input other than the two typed names can ever produce `no_trustline`.

## 14. `auth_entry_mismatch` has no signature and no row in the spec either

Same class as §12. `auth_entry_mismatch` is a member of the closed set
(`BUILD_SPEC.md:90`), so it keeps a table row, but the spec's taxonomy table
(`BUILD_SPEC.md` §6) has **no observation row** for it: no line in §6 names an
auth-entry content mismatch. `grep -n "auth_entry" BUILD_SPEC.md` returns only
`:89`, `:90` (the union members) and `:160` (`auth_entry_expired`'s row).

The nearest SDK codes are already mapped elsewhere, and remapping them would be
speculation:

| SDK code | provenance | currently mapped to |
|---|---|---|
| `invalid_exact_stellar_payload_wrong_asset` | `exact/facilitator/index.js:487` | `asset_mismatch` |
| `invalid_exact_stellar_payload_wrong_recipient` | `:495` | `facilitator_rejected` |
| `invalid_exact_stellar_payload_wrong_amount` | `:501` | `amount_mismatch` |
| `invalid_exact_stellar_payload_missing_payer_signature` | `:723` | `facilitator_rejected` |
| `invalid_exact_stellar_payload_unexpected_pending_signatures` | `:729` | `facilitator_rejected` |

None of them says "the auth entry does not match the payment that was sent", so
none of them is renamed. `auth_entry_mismatch` stays unreachable and the
reachability test records that.

**Related:** `SettlementWindowInput` (`packages/core/src/types.ts:422`,
`settlementWindow`) is carried on `Exchange` and **is not read by any rule** —
`grep -rn settlementWindow packages/core/src` returns the type declaration
only. The facilitator does return `settlementWindow` with
`firstValidLedger` / `lastValidLedger` / `currentLedger`, so a
`lastValidLedger < currentLedger` comparison would in principle be the one path
to `auth_entry_expired`. That path is **not** opened: no rule reads those
fields, and no test claims a cause from them. It is recorded here as the
candidate if a later turn decides to open it.

## 15. `@stellar/stellar-sdk` enters the workspace only through `probes`

`packages/core/package.json` declares no dependency and imports nothing outside
`./`; an eslint `no-restricted-imports` rule makes that structural rather than
habitual. `@stellar/stellar-sdk` `17.5.0` is added as a direct, exactly pinned
dependency of `packages/probes` (it was already in the lockfile as a transitive
dependency of `@x402/stellar`), because the probes build an unsigned
`invokeContractFunction` transaction and hand it to `simulateTransaction`. No
XDR is assembled by hand.

## 16. The probe layer reads the contract, not the classic trustline record

`packages/probes` answers two questions per account: does it exist, and does it
hold the asset. The first is `getLedgerEntries` on the account's ledger key — an
empty `entries` array is a fact ("no such account"), not an error. The second is
`simulateTransaction` on the SEP-41 contract, calling `balance(account)`.

Why the contract and not a classic trustline record: that is the read the
facilitator's own check amounts to. `@x402/stellar` 2.34.0 validates
`requirements.asset` against `STELLAR_ASSET_ADDRESS_REGEX = /^C[A-Z2-7]{55}$/`
(`dist/cjs/index.js`) and builds `invokeContractFunction` with method `transfer`
(`exact/client/index.js:290`); the facilitator rejects a payload whose
`contractAddress !== requirements.asset`
(`exact/facilitator/index.js:483-489`). A classic trustline read would answer a
different question than the one the payment actually fails on.

The transaction handed to `simulateTransaction` is unsigned
(`signatures.length === 0`), built with `Operation.invokeContractFunction` from
`@stellar/stellar-sdk` 17.5.0, which `packages/probes` pins exactly. No XDR is
assembled by hand and no key is ever loaded.

The failure signal is the diagnostic event text, compared against the same two
strings the official client matches (`dist/cjs/index.js:166-167`, copied into
`packages/probes/src/messages.ts` with provenance). A message that matches
neither string is **indeterminate**: the probe throws, the caller passes `null`
up, and `diagnose()` reports `cause: "unknown"` with the raw text in
`evidence.simulationError`. A probe that fails is never reported as a missing
trustline.

Priority when more than one thing is true: account missing → trustline missing
→ balance below the requested amount. `diagnose()` implements that order in
`causeFromProbes()`, and the tests assert it.

## 17. `settlementWindow` is carried but never read

`SettlementWindowInput` (`packages/core/src/types.ts`) has `firstValidLedger`,
`lastValidLedger`, `currentLedger` and `rpcRetentionLedgers`, and §12 above names
`lastValidLedger < currentLedger` as the one theoretical path to
`auth_entry_expired`. No rule reads those fields and no test claims a cause from
them. It stays as a recorded candidate, not an opened path.

## 18. The probe layer is where an indeterminate answer is allowed to exist

`runProbes()` reads payer and payee through `Promise.allSettled`, so one broken
read cannot take the other with it. A rejected read becomes a `null` snapshot and
its raw reason lands in `ProbeResults.simulationError`; `diagnose()` derives no
account-level cause from a `null` snapshot, so a timed-out probe can never come
out as `no_trustline`.

Caching is per `account + asset contract + network`, with a 5 s TTL and an
injectable clock so expiry is testable. Timeouts are real cancellations: an
`AbortController` is aborted at 3 s and the fetch is torn down, rather than a
promise race that leaves the socket open.

## 19. `packages/mcp` cannot sign, and the lint rule says so

`x402_submit` forwards a payload that was signed outside the lens
(§6). The boundary is enforced, not merely documented: an eslint
`no-restricted-imports` block over `packages/mcp` refuses `@x402/stellar`
(which is a signing client), `@x402/stellar/exact/*`, `@x402/core`,
`@stellar/stellar-sdk` and `@stellar/stellar-base` (`Keypair` is a signing
primitive), and refuses the signing entry points of `node:crypto`
(`createSign`, `createHmac`, `createPrivateKey`, `createVerify`). Hashing and
id generation stay allowed, which is why the rule names imports rather than the
module.

Proven with the same method used for §15: a restricted import added to
`packages/mcp/src/index.ts` makes `pnpm lint` fail, and removing it makes the
suite pass again.

`grep -rnE "Keypair|fromSecret|\.sign\(|signAuthEntr|sendTransaction|submitTransaction" packages/mcp/src`
returns nothing: the package has no signing path at all, not even a dead one.

## 20. A Stellar secret seed is refused at the tool boundary

`BUILD_SPEC.md` §13 requires that a supplied secret be refused. All three tools
scan their whole input for a 56-character `S…` strkey with a valid CRC16 before
doing anything else, and refuse the call when one is present.

The rule is one implementation: `packages/core/src/strkey.ts`
(`isStellarSecretSeed`, `containsStellarSecretSeed`, `findSeedPaths`), imported
by both `scripts/secret-scan.mjs` (the commit-time scanner) and
`packages/mcp/src/tools.ts` (the runtime boundary). There is no second copy to
drift.

The refusal names **the field** (`clientException.message`) and never the value:
the seed is not copied into the error message, the diagnosis, the trace or any
log line. Tests assert that the whole serialised result contains no substring of
the seed, and that a refused `x402_submit` makes no facilitator call and writes
nothing to the trace store.

## 21. `traceId` is derived from the payment, and from its payload when we have it

A logical payment can produce several settlement attempts: `@x402/core` 2.34.0
retries settle once and the facilitator reconciles against the hash (§3). All of
them must file under one `traceId`, so the id is a function of the payment, not
of the attempt:

```
traceId = "x402:" + sha256(network ␀ payer ␀ payee ␀ asset ␀ amount ␀ paymentDigest)[0..32]
```

The five parameter fields are the ones the 402 fixes, and they are **not
sufficient on their own**: two separate payments from the same payer to the same
payee, in the same asset, for the same amount are five fields being equal
while being two payments. Appending the digest of the signed payload fixes that,
because the payload is stable across the attempts of one payment and different
between two payments.

**The digest is of the payload, and the payload is stable across a settle
retry.** `@x402/core` 2.34.0's `settleWithPendingRetry` receives the payload
once and passes the *same object* to both facilitator calls —
`dist/cjs/server/index.js:1967` (`let settlePayload = paymentPayload;`),
`:2116` (`facilitatorClient.settle(settlePayload, effectiveRequirements)`) and
`:2127` (the single retry, same `settlePayload` reference). Only an optional
`enrichSettlementPayload` hook can add fields between the two
(`:1970-1979`), and it is additive and never touches `payload.transaction`. So
the signed envelope is byte-identical on both attempts, and so is its digest.

An earlier revision of this note claimed "the nonce differs between attempts".
That was wrong. A nonce *is* random per authorization entry — the Stellar SDK
generates it with `Keypair.random().rawPublicKey()` and `Int64(bytesToInt64(kp))`
(`@stellar/stellar-sdk` `lib/esm/base/auth.js:151-152`) — but
`@x402/stellar` 2.34.0 signs the transaction once, at
`dist/cjs/exact/client/index.js:328` (`transaction: tx.built.toXdr()`), and
thereafter only re-sends the XDR. A fresh nonce would require a second signing,
which does not happen: a retry re-submits, it does not re-sign.

Deliberately excluded from the id are the facilitator's `transaction` hash and
anything else the facilitator returns — those describe the submission, not the
payment, and a resubmission gets a different one. A random UUID could not do
this at all: nothing in it links a retry to the first attempt.

**The limit, stated rather than hidden.** `x402_diagnose` has no payload unless
the caller supplies `paymentPayload`; when it is absent the id falls back to the
five parameters and two distinct payments with identical parameters *are*
indistinguishable. That is not silent: `evidence.traceCorrelation` is
`"parameters"` in that case and `"payment"` when the digest was used, and
`evidence.paymentDigest` is the digest itself. Only the digest travels — the
transaction envelope is never stored, diagnosed or returned
(BUILD_SPEC.md:192 asks for exactly this, a fixed-length hash in place of
signature bytes).

A caller may pass its own `traceId`, which is how an attempt observed elsewhere
joins an existing trace; that value is kept unchanged.

## 22. Results are structured content, and the schema is bound to the type

Every tool declares an `outputSchema` and returns `structuredContent`.
`@modelcontextprotocol/sdk` 1.32.3 validates the result against that schema and
rejects a handler that returns none (`dist/esm/server/mcp.js:250-260`), so the
schema is enforced by the SDK rather than by convention.

The schema is not a hand copy of `Diagnosis`: `packages/mcp/src/schema.ts` ends
with `Equals<z.infer<typeof diagnosisSchema>, Diagnosis>` assertions for the
diagnosis and for each literal field, so a change in core that the schema does
not follow fails `pnpm typecheck`. The enums are built from core's frozen
`STAGES`/`OUTCOMES`/`CAUSES` tuples, so a member added in core appears in the
schema without an edit here.

The one `JSON.stringify` in the package builds a facilitator **request body**
(`facilitator.ts`), never a diagnosis: no code path turns a `Diagnosis` into a
string. Text content accompanies the structured content and is never the only
carrier.

## 23. Payee trustline findings no longer outrank payer findings

An earlier revision of rule 5 checked the payee first: a payee without a
trustline produced `no_trustline` with `accountRole: "payee"` even when the payer
had no trustline either. That is the wrong account to name. Nothing the payee
does unblocks a transfer whose sender cannot hold the asset, and an agent sent to
the payee would fix the wrong side.

The order is now: payer account missing → payer unfunded → payer trustline
missing → payer balance below the amount → payee trustline missing.
`evidence.account`/`accountRole` name the account the cause points at, and the
payee's own finding is kept beside it in `evidence.payeeAccount` and
`evidence.payeeTrustlineExists` rather than dropped, so a diagnosis of "both
sides" shows both.

## 24. The store is append-only, and retention is a different operation

`@x402-lens/store` writes rows and never edits them. `packages/store/src` has no
`UPDATE` and no `DELETE` outside one statement, and that one drops a **whole
trace** (`DELETE FROM attempts WHERE trace_id = ?`) — every attempt of the oldest
payments, so a trace that survives is always complete.

Those are different things and it is worth being exact about it: an edit would
change what an attempt said, whereas a retention drop only forgets that a
payment was ever seen. A store that is append-only *and* bounded therefore has
exactly one destructive operation, and this is it. Three limits apply, all
configurable, defaults 7 days / 1000 traces / 8 MiB of diagnosis text, applied
oldest-first on each append — `append()` runs the pass itself (§26).

`journal_mode = WAL` is set explicitly at open (`sqlite.ts`), which means a
`-wal` and `-shm` sidecar exist while the store is open; `close()` checkpoints
with `wal_checkpoint(TRUNCATE)` and releases the handle, so a closed store is one
file. Sidecar cleanup is asserted from the directory listing in
`packages/store/test/sidecar.test.ts` rather than assumed — an orphaned sidecar
is the kind of thing that gets noticed months later.

The schema version lives in `PRAGMA user_version` (currently 1). Migrations are
forward-only and additive: a later build raises `SCHEMA_VERSION` and adds one
numbered step per version inside a transaction, so an older file is brought
forward one step at a time, and a file newer than the build is refused rather
than misread. There is no down-migration — the rows are a record, and a record is
not rewritten.

**Driver choice.** `better-sqlite3` 13.2.0, pinned, as BUILD_SPEC.md:57 names.
It ships prebuilt binaries for eight platforms including `linux-x64`, so CI needs
no compiler; the local clean install built with `node-gyp` and the CI workflow
asserts the module loads before the test step runs. `node:sqlite` was measured as
an alternative (it works on node 22.22.2, 3.51.3, and also cleans up its sidecars
on `close()`) and rejected: it is experimental, prints an `ExperimentalWarning`
on every open, and would have been a deviation from the spec for no gain.

## 25. Two payments with the same parameters were colliding on one `traceId`

Deriving the id from network, payer, payee, asset and amount alone is not
injective over payments: two separate payments with those five fields equal
produced the same id and therefore read as one payment with two attempts — a
retry group that was never a group. The explorer and the store both key on this
id, so the mistake would have shown up as merged payment histories.

The digest of the signed payload is now part of the key (§21). The digest is
stable across a retry because `@x402/core` re-sends the same payload object
(`dist/cjs/server/index.js:1967,2116,2127`) instead of re-signing, and different
between two payments because the envelope carries a random authorization nonce
(`@stellar/stellar-sdk` `lib/esm/base/auth.js:151-152`).

When no payload is available the five-field fallback remains, and it is reported
rather than silent: `evidence.traceCorrelation` is `"parameters"` then and
`"payment"` otherwise, and `evidence.paymentDigest` is the digest itself. The
residual limit — two distinct payments with identical parameters and no payload
cannot be told apart — is stated in the README as well, because a caller who
never sends a payload gets the weaker identity and ought to know it.

## 26. Retention runs on append, and a second connection waits its turn

`append()` applies the retention limits itself, so a process nobody supervises
cannot grow without bound (BUILD_SPEC.md:195). `prune()` is still public and
returns what the pass did; `pruneOnAppend: false` turns the automatic pass off
for bulk loads and for the tests that drive `prune()` by hand, and is not a
supported way to run unattended.

Cost was a design constraint rather than an afterthought, because the pass runs
on every write. The store keeps two running totals (`bytes`, `traces`) that are
read from the database once and then kept in step on each append, and each
append pays exactly one indexed `COUNT(*)` on `attempts_time` to answer "is
anything older than the cutoff?". The aggregate queries (`GROUP BY trace_id`)
only run when a limit is actually crossed, so a healthy store pays neither of
them. The byte cap is measured in **bytes**, not characters — `LENGTH(CAST(text
AS BLOB))` in SQL and `Buffer.byteLength` in JS — because a condition sentence
can carry non-ASCII text.

`busy_timeout` is set explicitly at open, default 5000 ms, configurable through
`SqliteStoreOptions.busyTimeoutMs` and readable back through
`store.busyTimeout()`. Reason: the explorer will read the store while the MCP
server writes to it. With WAL, readers never block a writer and a writer never
blocks readers; what `busy_timeout` covers is the writer-versus-writer case, and
the transient case of a reader holding a checkpoint. Measured (same process, two
connections — `packages/store/test/concurrency.test.ts`): interleaved appends
from two connections both land in one shared sequence; a reader opened alongside
a writer sees each committed append at once; and a connection blocked by an open
`BEGIN IMMEDIATE` on another handle waits and then raises `SQLITE_BUSY` at its
own timeout (60 ms configured, waited ≥ 40 ms before failing), writing again
normally once the lock is released.

**Not measured, and therefore still open:** two *separate processes* contending
for the same file. The lock semantics are SQLite's, not this package's, and the
in-process test above exercises the same pragma, but cross-process contention
has not been observed here. Migration 1→2 is likewise a design note only: there
is a `switch` on `user_version` with one case; no second step exists yet.

## 27. `examples/broken` is the only signing code, and one grep criterion was narrowed

The demo has to produce real failures on testnet, so it signs; nothing else in
the repository may. The boundary is enforced with eslint rather than described:
`packages/{core,probes,mcp,store}` carry a
`@typescript-eslint/no-restricted-imports` block that refuses
`@x402-lens/example-broken` and anything matching `**/examples/*`. The rule name
matters — it is the typescript-eslint rule, not the base one, because the two
lists are independent and both apply; adding the ban to the base rule replaced
the per-package import bans instead of extending them, which was observed while
writing this block (core's `node:http` ban stopped firing). Both rules now fire
in a single `pnpm lint` run on one file, which is the proof kept for it.

`Keypair.fromPublicKey` is allowed inside `packages/probes` and the grep
criterion was narrowed to say so. It is not a signing primitive: it encodes a
public key into an `xdr.AccountId` for a `getLedgerEntries` key and holds no
secret. The criterion used from here on is

```
grep -rnE "Keypair\.fromSecret|Keypair\.random|fromSecret|\.sign\(|signAuthEntr|sendTransaction|submitTransaction" packages/{core,probes,mcp,store}/src
```

which returns nothing, while the older pattern that also matched `Keypair`
returned the one legitimate `fromPublicKey` call. Two attempts to replace it —
`Address.toAccountId()` (absent from the 17.5.0 typings) and
`xdr.PublicKey.publicKeyTypeEd25519` fed to `LedgerKeyAccount` (wrong type) —
were abandoned rather than pursued; the encoding stays as it was, and the
criterion, not the code, was wrong.

What the scenarios record, and which of them are real, is stated in the README
and in each fixture (`"source"`, `"realTestnet"`). Scenarios 1 and 2 are testnet
ledger 6371468 and fail before a signature is asked for — the capture hands the
scheme a signer that throws if called, so the absence of a signing request is
proved, not assumed. Scenario 3 is arranged by a local stub resource server:
a real facilitator always echoes `PAYMENT-RESPONSE`
(`@x402/core` 2.34.0 `dist/cjs/http/index.js:1270`), so no real server produces
that state.

## 28. The explorer is a viewer, and the rules that keep it one

BUILD_SPEC.md §4 names `packages/explorer/` as "web UI reading the trace store"
and does not name a framework. No React, no bundler, no templating engine: the
whole UI is a string renderer over two routes plus a `node:http` server. That is
the least dependency that can still be audited line by line, and it removes the
escape hatches a framework would add — there is no JSX, so `react/no-danger` has
nothing to attach to and the ban is written as eslint `no-restricted-syntax`
instead (`dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`,
`insertAdjacentHTML`), in the same `no-restricted-syntax` list as the
numeric-conversion selectors.

That list being one list is the same lesson as §27: two eslint config blocks
declaring the *same* rule name replace each other rather than merging, so a
second block for the "no `Number()`" selectors silently switched the injection
selectors off. Observed while proving the rule fired, and fixed by merging the
selectors into one block. The proof kept is a lint run on a file that carries all
three constructs, reporting three errors from one rule name.

Amounts never become numbers: `formatStroops()` is string slicing and
`padStart(7, "0")`, and a test formats `9007199254740993` (2^53 + 1, which a
double would round to 2^53) and asserts the full digit string survives. The
eslint rule bans `Number()`, `parseInt` and `parseFloat` in `src/`, so the
compiler is not the only thing standing between a stroop string and a float.

The read path opens better-sqlite3 with `readonly: true, fileMustExist: true`. A
test reaches past the class through a cast and asserts an `INSERT` on that handle
throws `readonly` — the guarantee is the connection's, not the API's, so it holds
even if someone adds a method. The reader refuses a `user_version` above the one
it knows instead of parsing columns it has never seen.

Two side effects worth recording:

- **A readonly reader recreates `-shm`/`-wal` and cannot remove them.** The writer
  checkpoints on close (§26); checkpointing is a write, so the reader cannot.
  Observed and asserted in `packages/explorer/test/store-reader.test.ts`. Both
  names are already in `.gitignore`.
- **A `readonly` connection to a WAL database reports `journal_mode = wal`**, so
  the reader does not need to set or check it, and does not.

`stellar.expert` URL shape was verified against the real API, not assumed:
`https://api.stellar.expert/explorer/testnet/tx/<hash>` answers 200 for
`7eb6ac0c795412c6497f7b334ec72fecdfc500a55e01313fca94694e01cf095d` (testnet,
ledger 6371586) and 404 for a bogus hash; the same hash on `/public/` answers
402, which confirms the network segment is what chooses the explorer. The HTML
route `https://stellar.expert/explorer/{public,testnet}/tx/<hash>` answers 200
for any path, valid hash or not, so the *HTML* status is not a check of anything
— the API is what was used to verify the shape.

## 29. The public explorer decodes the envelope itself, and can only see the ledger

`apps/web` reads a transaction from public Horizon in the browser and has no
server of its own. Two consequences were decided rather than stumbled into:

**The Stellar SDK is not in the bundle.** `@stellar/stellar-sdk` is a signing
library and a large one; the public page needs to find one operation kind inside
an envelope and read three arguments out of it. `apps/web/src/xdr.ts` is a
minimal, read-only XDR walk (big-endian, 4-byte aligned, union arm first) that
finds `invokeHostFunction` → `invoke_contract` → function name `transfer` with
three address/i128 arguments, and returns `null` for an envelope it does not
understand instead of guessing. An envelope it cannot read produces "does not
look like an x402 exact payment", not a diagnosis. Addresses come out as strkeys
through `@x402-lens/core`'s `encodeContractStrkey` / `encodeAccountStrkey` — the
same encoder the rest of the repository uses, verified byte-for-byte against
`StrKey.encodeContract` for the testnet USDC asset id
(`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`), never raw base64.

**Only `confirm` is observable.** The six stages are the spec's
(BUILD_SPEC.md:71-77) and come from `STAGES`, but the chain knows none of
`challenge`, `sign`, `verify`, `settle` or `deliver`. `ledgerPipelineFor()` in
`@x402-lens/ui` marks everything but `confirm` as `not_observable`, which the UI
writes out as the sentence "not observable from the ledger". Filling those in
from the final outcome would be a report about steps nobody observed, which is
the failure mode this project exists to avoid.

**The verdict is core's.** The contradiction banner — "This payment settled. Do
not retry." — is drawn when `diagnose()` sets
`evidence.facilitatorContradictedLedger`. The web page has no copy of that rule:
it builds a `FacilitatorReplyInput` from the pasted receipt and a
`SettlementResolution` from the Horizon record (`resolved: true,
resolvedBy: "ledger"`), and reads the field back.

**A shape match is not a verdict.** A SEP-41 `transfer(from, to, amount)` is
what an x402 exact payment calls on the ledger; it is also what plenty of other
payments call. The page says "Matches the SEP-41 transfer shape used by x402
exact payments. This does not confirm an x402 payment was made." and the example
rows carry the badge "shape only". Two of the three examples (`8eaa21fb…`,
`b186cacc…`) are shape matches only, and the third (`7eb6ac0c…`) is a contract
call to `trade` and is the negative example on purpose.

## 30. One markup sink, escaped at the point of use, under a strict CSP

The public page writes the DOM once, with `innerHTML`, in `app.ts` — a line
marked with an eslint-disable that names it as the only sink. Everything the
eslint block refuses elsewhere (`innerHTML`, `outerHTML`, `insertAdjacentHTML`,
`dangerouslySetInnerHTML`) stays refused in `apps/web/src`. The alternative —
building the DOM node by node — was rejected because the renderer is already a
string function shared with the local explorer, and one sink with every value
escaped is easier to audit than a tree of `createElement` calls.

That makes escaping the whole guarantee, so it is tested as one: a receipt whose
`transaction`, `errorReason` and `payer` fields carry
`<img src=x onerror=alert(1)>` renders with no `<img` and no live `onerror` in
the markup, and the escaped form is asserted present. The `problem` string of an
undecodable receipt is escaped the same way.

The CSP is `default-src 'none'`; `style-src 'unsafe-inline'` (the stylesheet is
inline, and that allowance is nowhere else); `script-src 'self'` — the bundle is a
file next to the page, so there is no reason to allow inline script; `connect-src`
exactly `https://horizon-testnet.stellar.org https://horizon.stellar.org`;
`img-src 'none'`, `base-uri 'none'`, `form-action 'none'`. The policy is a `meta`
tag built by `documentShell()`, which the build writes into `index.html` — the
first draft rendered the whole document at runtime and put the `meta` tag inside
`body`, where a browser ignores it, so the shell is now built once and the
runtime only fills `#app`.

**The seed refusal happens before the network.** `classifyHashInput` runs the
shared CRC16 strkey test on both boxes; a seed produces a page that says so and
`evaluate()` returns before `lookupTransaction` is called. A test asserts the
fetch spy saw **zero** calls. A pasted signed payload is refused by shape with
the sentence "Signed payloads are payment authorizations. This tool never accepts
them."

**The bundle is checked as an artifact.** `build.ts` throws if the bundle
contains `submitTransaction`, `sendTransaction`, `Keypair.fromSecret`,
`simulateTransaction`, `signAuthEntry` or `signTransaction`, and the CI job
greps the built file for the same six. Nothing in `apps/web` can sign: the
eslint block refuses the SDK, the x402 runtime and the examples, and the build
is a browser bundle with no Node builtins in it.

## 31. The x402 shape rule: four conditions, not "is it a transfer"

§29 recorded the public page as treating any single SEP-41
`transfer(from, to, amount)` as an x402 shape match. That was wrong, and the
example set was wrong with it: `8eaa21fb…` and `b186cacc…` were offered as
"shape only" examples, and the arranged ledger-case receipt was hung on
`8eaa21fb…`, when neither is a payment a facilitator would ever settle.

**Why they are not.** A facilitator builds the settlement transaction from its
own account: `@x402/stellar` 2.34.0 `dist/cjs/exact/facilitator/index.js:311`
selects a signer, `:321` reads that account from the network
(`server.getAccount(signer.address)`), and `:322` rebuilds the transaction with
`new TransactionBuilder(facilitatorAccount, …)` — the facilitator's account is the
source — while the payer only signs the authorization entry. So in a real x402 payment the transaction source is the
facilitator and `transfer.from` is the payer — two different accounts. In
`8eaa21fb…` the source *is* `transfer.from` (`GC4AHT7O…`) and the authorization
entry's credentials are `sorobanCredentialsSourceAccount`; in `b186cacc…` a
sponsor pays the fee but the inner source is still `GDEDGFSQ…` = `transfer.from`,
and its entry is `source_account` too. The payer sent those transactions itself.
Calling them x402-shaped told a reader a facilitator had settled them.

**The rule now, and where it comes from.** The facilitator's own verification
checks the things this page can see from an envelope, in this order:

| condition | source |
| --- | --- |
| one operation, `invokeHostFunction`, `invoke_contract` | `exact/facilitator/index.js:460`, `:464`, `:474` |
| function name `transfer`, three arguments | `:483` |
| `from` is not the facilitator's address | `:491` |
| an authorization entry exists | `:690` |
| its credentials name an address (`ADDRESS` / `ADDRESS_V2`), not `source_account` | `:692`, and `getAddressCredentials` in `dist/cjs/index.js:219` |
| root invocation has no sub-invocations | `:714` |
| the payer signed it | `:727` |

The page cannot ask the last two things of the chain — whether a signature is
present needs the simulation, not the envelope — so the shape rule keeps the
four it can read from the envelope's own bytes: `transfer` with three arguments;
`transfer.from` is not the transaction's own source; an authorization entry names
`transfer.from` as the address that signed; the root invocation has zero
sub-invocations. (The full facilitator also checks `contractAddress ===
requirements.asset` and the recipient and amount, `:480`, `:496`, `:505`; those are
comparisons against the 402 requirements, which this page never has.) `xdr.ts` now walks
`SorobanAuthorizationEntry` (credentials arm, `SorobanAddressCredentials`,
`SorobanAuthorizedInvocation` and its `SorobanAuthorizedFunction` union, the
delegate signatures of `ADDRESS_WITH_DELEGATES`) to read them. It reads what it
skips rather than refusing an arm it does not interpret, because an unused
`ScVal` signature — `scvVec[scvMap]` in `e1428dc4…` — is what made the first
attempt fail: an earlier version of the reader stopped at the arms a transfer
needs and lost the entry's address.

**What a match means.** `shapeOf()` returns `shaped` plus the failed condition.
The page then says one of three things: "Looks like an x402 exact payment" (all
four hold; still "does not confirm an x402 payment was made"), "transfer, not
x402-shaped" (the call is a transfer, a condition fails; the failed condition is
printed and **no diagnosis is shown**), or "This transaction does not look like
an x402 exact payment on Stellar" (not a transfer at all). `evaluate()` diagnoses
only in the first case, so the page can no longer tell the facilitator story
about a transaction its own sender sourced.

**The examples were re-searched, not assumed.** Horizon testnet and mainnet were
scanned, 20 000 operations each (100 pages of 200), for `invoke_host_function`
operations whose function name was `transfer`. Testnet: 314 transfers, of which
4 had both `from` and `to` as account addresses and met the four conditions;
mainnet: 8 transfers, none meeting them. The four are `e1428dc4…` (ledger
6389637), `e4ab4ddd…` (6389636), `90781117…` (6389629) and `398a8515…` (6389627);
`e1428dc4…`, the newest, is the positive example and the other three are spare.
The scan overshot a two-attempt limit — the first two attempts read the wrong
`parameters` index and returned zero — and that is recorded rather than smoothed
over. Two of the four share a (from, to, amount) pair, which says nothing about
who paid twice and is not claimed as evidence of anything.

**The asset is XLM, not USDC.** `Asset.native().contractId(Networks.TESTNET)`
is `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`, which is the
contract `e1428dc4…` transfers, so the amount is 1.0000000 XLM (10 000 000
stroops). The SDK's testnet default asset
(`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`) is a different
contract and is not what this transaction moved. The example, the fourth
`examples/broken` scenario and the arranged receipt all say XLM.

**The fourth scenario now says both halves.** Its fixture reads
`"realTestnet": true` — the ledger half is a real testnet settlement with the
x402 shape — and its summary says so in one line: *"Real x402-shaped settlement
on testnet. The facilitator reply is arranged."* No facilitator is known to have
reported a failure for `e1428dc4…`; the reply was constructed, and the arranged
header's payer and hash were regenerated for the new transaction. The README
also says in one line that the transaction is not ours: it was found by scanning
Horizon, and who made it is not known here.

**Not searched, on purpose.** The page does not look for other transactions with
the same payer, payee and amount, and claims nothing about a second payment.
That would need a wider Horizon query than one hash and would be a guess dressed
as evidence. `SDK_NOTES` §25's `traceCorrelation: "parameters"` limit is unchanged.

## 32. The arranged receipt is labelled on the page, and only for the example

`?example=header` loads the constructed receipt, so the page has to say so where
the reader looks first. Three changes, and one deliberate abstention:

- a strip above the banner: "Example: the facilitator reply below is arranged.
  The ledger record is real." — the ledger half of the case is a real testnet
  settlement, and the receipt half is not;
- the banner now reads "The receipt says the facilitator reported a failure for
  this transaction and the ledger recorded it as successful", a sentence about
  the receipt rather than about the world;
- the receipt heading is "Example receipt (arranged)" instead of "Receipt you
  supplied".

The flag behind those three is `evaluate()`'s `headerArranged`, set only from
the route's `example=header` parameter and never inferred from the header's
content. A value a user pastes into the form may be the same base64 string, and
the page still says "Receipt you supplied" and uses the word arranged nowhere:
the page cannot know where a pasted value came from, and calling it arranged
would be a guess in the other direction. The e2e run asserts both halves — the
example route shows "arranged", a receipt typed into the form does not.

The strip used a class named `.arranged`, which collided with the word in the
inline stylesheet and made a `page.content()` check pass for the wrong reason.
The class is now `.example-strip`; the e2e test reads `innerText` rather than the
raw HTML, since a stylesheet is exactly the kind of text it does not want to
match.

## 33. The page names the native asset by its contract id, from memory

`Asset.native().contractId(Networks.TESTNET)` is
`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` and the public network's
is `CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA`. Both are protocol
constants, so `apps/web/src/assets.ts` carries them and the page labels a
transfer of either as "XLM (native)" with the amount as "1.0000000 XLM (10000000
stroops)". No network call is made to learn a ticker, and nothing else is
recognised: an unknown contract keeps its contract id and gets no unit, because
a guessed ticker would be a false claim about someone's asset.

The two constants are checked against the SDK offline, in
`packages/probes/test/native-asset.test.ts` — the only place in this repository
that calls `contractId` — so a protocol change or a typo in a 56-character id
fails a test rather than mislabelling a payment.

The transfer table's last row was also shortened: the label is "tx source" and
the sentence about what that account is on a settlement ("the account that sent
the transaction; on an x402 settlement that is the facilitator's, not the
payer's") sits under the value instead of in the grid's label column, where a
long label pushed the value column out of line and made the phone-width page
overflow horizontally. Measured at 390×844: the document's `scrollWidth` is now
equal to its `clientWidth`.

## 34. A receipt that names another transaction is not compared at all

A `PAYMENT-RESPONSE` value carries the hash of the transaction it answers for.
That field is a claim, and if it does not match the hash on the page the receipt
is simply not evidence about this transaction: comparing the two would put a
"facilitator said failed, ledger said success" banner on a transaction the
receipt never spoke about.

`apps/web/src/evaluate.ts` therefore checks the receipt's `transaction` against
the hash Horizon answered for, case-insensitively after trimming, **before** it
hands anything to `diagnose()`: on a mismatch `header` is set to `null` and
`headerMismatch` carries the hash the receipt named. With no receipt there is no
comparison, no cause, no banner, and `contradictionOf()` returns null. The page
draws a warning in place of the receipt block, naming the receipt's own hash
shortened and escaped — the value is attacker-controlled text and goes through
`escapeHtml` like every other receipt field.

`?example=header` gets the same treatment from the other side: the arranged
receipt belongs to one transaction, so the parameter is honoured only when the
route's hash is that transaction. At any other hash the parameter is dropped
before classification (`EvaluateInput.exampleParameterIgnored`), the receipt is
never read, and `headerBlock()` draws nothing at all — a section saying "no
receipt was supplied" would suggest one had been expected.

Two things were also cut from the page while this was open. The
"transfer, not x402-shaped" paragraph explained the facilitator's role twice —
once inside the shape rule's own reason string and again as a sentence after it;
the reason string stands alone now. And the hidden-pipeline note said "a
diagnosis needs a transfer the page could read", which is wrong for a transfer
the page read perfectly well and refused on its shape; a transaction with no
transfer keeps that sentence, a transfer that fails the shape rule reads "No
pipeline is shown: this transfer is not x402-shaped."

## 35. One real payment, made by a package nothing else may import

Everything else in this repository diagnoses payments made by strangers. One
transaction was made by us, so that the read-only path could be shown against a
payment whose whole story is known:

- transaction `f50379e33c3a3d25230cf111caa2d3712c017de12f5a667a061760f8b9f99df7`,
  testnet, ledger **6401382**, `successful: true`
- payer `GBG37BBWP7LBNNHDD5NEDVV7QNRQCHEJOZFLZI2DMZN6O7NYV6C3TX4L`, payee
  `GCNMGODQUJAEU66AF2ZQZHPGNJVAUTGEQE3G3T5B2OLPLH5HPFZKE5PS`,
  1000000 stroops of the native asset (XLM SAC
  `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`)
- envelope: **fee bump**. `source_account` and `fee_account` are the
  facilitator's (a sponsor), the inner transaction's source is that same
  facilitator account, and the transfer's `from` is the payer — which is exactly
  the four-condition shape rule `§31` describes: `from ≠ source`, an
  authorization entry with `address` credentials naming the payer, and no
  sub-invocations. `decodeEnvelope` on the saved record returns
  `shape: { shaped: true, reason: null }`.

**The flow, and where each step is allowed to live.** `examples/pay` is a
separate workspace package. It is not a dependency of `packages/` or `apps/`,
and `examples/pay/test/isolation.test.ts` reads the `package.json` and the
sources of core, mcp, web and explorer and fails if any of them names
`examples/pay` or contains a signing call (`sign`, `signAuthEntry`,
`Keypair.fromSecret`, `submitTransaction`, `simulateTransaction`). Both the
ESLint configuration and that test enforce the same boundary from two sides.

Inside the package: the network gate (`src/guard.ts`) refuses any CAIP-2 id that
is not `stellar:testnet` and any passphrase that is not `Networks.TESTNET`,
**before** a keypair or a transaction exists. `Keypair.random()` runs in memory;
friendbot funds it; a loopback resource server answers 402 with an
`exact`/`stellar:testnet` accepts entry; `@x402/stellar`'s own client
(`ExactStellarScheme` + `x402Client` + `x402HTTPClient`) builds the transfer and
signs the authorization entry; the resource server forwards the signed payload to
the facilitator's `/verify` and `/settle` and echoes `PAYMENT-RESPONSE`. Nothing
was hand-rolled: the transaction is the official client's, which is what makes it
a payment rather than a shaped transaction.

**Which facilitator, and why not the one configured for the lens.** The
OpenZeppelin testnet endpoint the rest of the repository points at answers 401
without an API key: `POST https://channels.openzeppelin.com/x402/testnet/supported`
returned, verbatim, `{"success":false,"code":401,"error":"Unauthorized"}` (the
same body from `/verify`). No credential is stored in this repository. The public
**x402.org** facilitator advertises `{"x402Version":2,"scheme":"exact","network":"stellar:testnet","extra":{"areFeesSponsored":true}}`
on `GET /supported`, needs no key, and settled this payment.
`X402_FACILITATOR_URL` overrides the endpoint so an operator with key can point
the package at OpenZeppelin later.

**What is kept, and what is not.** The seed is never written, printed, logged or
committed: `src/pay.ts` prints the public keys, the hash, the receipt's `success`
field and Horizon's `successful`/`ledger`. The `PAYMENT-RESPONSE` header beyond
its `success` field was not stored, so the diagnosis shown for this transaction
rests on the ledger's own resolution (`resolvedBy: "ledger"`,
`ledgerOutcome: "success"`). The web example reads
`apps/web/test/fixtures/tx-ours.json`, saved once from Horizon; the payment is
never re-run to refresh it.

**The page's fifth example.** `apps/web/src/examples.ts` carries it as
`OUR_PAYMENT_HASH` with the badge "ours, a real x402 payment", and the landing
page's sentence under the list says which row is ours, because the other four
rows are other people's transactions. It is the only example where the
four-condition shape verdict and an actual x402 payment agree. The MCP server's
stdio transport (`packages/mcp/src/stdio.ts`, `pnpm -C packages/mcp serve`, store
selected by `X402_LENS_DB`) is what `AGENTS.md`'s config block points at, and it
is how an agent asks about the same hash off-line.
