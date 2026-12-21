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

Called from `createPaymentPayload` at two points, before any facilitator request:
once after `AssembledTransaction.build` (simulation) and once after
`signAuthEntries`. So for these two failures **no request reaches the
facilitator at all** — there is no reply to diagnose, only an exception.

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
