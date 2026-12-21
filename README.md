# x402-lens

A read-only diagnostic layer for x402 payments on Stellar. When a payment fails,
it tells you why, from the ledger, instead of forwarding the facilitator's error.

**Status: steps 1 through 7 of the build order are done** — repository skeleton,
CI, the `Diagnosis` contract, the declarative cause ruleset, the read-only ledger
probe layer, the MCP server, the append-only trace store, the three broken
payment scenarios under `examples/broken`, and the explorer. Step 8 (README,
measured numbers, clean-clone test) is next. See
[`docs/SDK_NOTES.md`](docs/SDK_NOTES.md) for the reconciliation with
`@x402/stellar` 2.34.0.

**CI is configured but has never run for this repository.** The working copy has
no git remote, so `.github/workflows/ci.yml` has not executed once. Every number
in this README comes from a local `pnpm verify` on macOS, not from a green
pipeline.

## Layout

```
packages/core/     diagnosis engine, types. No I/O, no server, no SDK.
packages/probes/   read-only Soroban RPC reads: account, trustline, balance
packages/mcp/      three MCP tools. Never signs, never holds a key.
packages/store/    append-only trace store. SQLite via better-sqlite3, plus an
                   in-memory implementation under the same contract tests.
packages/explorer/ local, read-only web view of the store. Binds 127.0.0.1 only.
docs/SDK_NOTES.md  what the SDK actually does, with source quotes
```

### The MCP tools

| tool | what it does |
| --- | --- |
| `x402_diagnose` | Diagnose an exchange that already happened, from a captured request and response. |
| `x402_submit` | Forward a payload signed **outside** the lens to a facilitator, then diagnose the reply. |
| `x402_trace` | Every settlement attempt filed under one `traceId`, oldest first. |

There is no `x402_pay`: §11's version is not implementable without signing, and
§3 forbids signing (deviation 1 below).

Every tool returns a `Diagnosis` as **structured content**, validated against a
schema bound to core's `Diagnosis` type at compile time. A Stellar secret seed in
any tool input is refused before anything else happens, with a message that names
the field and never the value.

`packages/core` never performs I/O: it declares a `LedgerProbes` interface and
the caller injects an implementation. `packages/probes` is that implementation,
and it is the only package that talks to the network. It never signs and never
submits: the only JSON-RPC methods it sends are `getLedgerEntries`,
`simulateTransaction` and `getTransaction`.

### Live testnet tests

The probe tests run against recorded fixtures and never touch the network. One
file of opt-in tests reads the public testnet instead, and is skipped unless you
ask for it:

```bash
X402_LENS_LIVE=1 pnpm -C packages/probes test
```

The store tests touch no network and no shared file: each opens its own database
under a temporary directory and closes it in `afterEach`, and the retention and
ordering tests run on an injected clock rather than waiting. Retention runs at
the end of every `append()` (7 days / 1000 traces / 8 MiB by default), so a
running store bounds itself; `busy_timeout` is set to 5000 ms at open so the
explorer can read while the MCP server writes.

CI never sets the flag. Run it by hand after changing anything under
`packages/probes/src`, because the fixtures only prove the parser still reads
the reply shape the testnet answered on the day they were recorded.

### The trace store

`@x402-lens/store` is append-only: a stored attempt is never edited, and the API
has no update or delete. The only statement that removes rows is the retention
pass, which drops *whole traces* — every attempt of the oldest payments — rather
than rewriting a record. Limits are configurable (defaults: 7 days, 1000 traces,
8 MiB of diagnosis text) and run on each append.

Every write is scanned for a Stellar secret seed first; a record that carries one
is refused, and the refusal names the field and never the value.

`journal_mode = WAL` is set explicitly at open, and `close()` checkpoints and
releases the log, so a closed store is one file with no `-wal`/`-shm` sidecar
left behind. The schema version lives in `PRAGMA user_version`.

### What a `traceId` identifies

`traceId` is `sha256(network, payer, payee, asset, amount, payloadDigest)`. The
five parameter fields alone are not enough: two separate payments from the same
payer to the same payee, in the same asset, for the same amount would collide
and read as one payment with two attempts. The digest of the signed payload
separates them, and the digest is stable across a settle retry because
`@x402/core` re-sends the same payload object rather than re-signing it.

When no payload is available the id falls back to the five fields, and
`evidence.traceCorrelation` says `"parameters"` instead of `"payment"` — two
distinct payments with identical parameters are then **not** distinguishable.
That is the limit, stated rather than hidden; the digest itself is in
`evidence.paymentDigest`.

## The three broken scenarios

`examples/broken` is the demo, and the only package in this repository that may
sign: it is the only importer of `@x402/stellar`'s client. Nothing under
`packages/` can import it — an eslint rule
(`@typescript-eslint/no-restricted-imports`) refuses the import, and the same
rule set refuses signing primitives inside the packages.

| scenario | where it comes from | what fails | cause |
| --- | --- | --- | --- |
| `missing-trustline` | **real testnet**, ledger 6371468 | `TrustlineMissingError` before signing | `no_trustline` |
| `insufficient-balance` | **real testnet**, ledger 6371468 | `InsufficientBalanceError` before signing | `insufficient_balance` |
| `no-payment-response` | **arranged**, not observed — local stub resource server | 402 with neither receipt header | `payment_response_missing` |

The third one is a constructed state, recorded as such: its fixture says
`"source": "stub-resource-server"` and `"realTestnet": false`. A well-behaved
facilitator always echoes `PAYMENT-RESPONSE`, so a capture of this failure from
a real one is not possible; the script starts a local HTTP server that answers
402 and withholds the header. The fixture is not passed off as a capture.

**Scenarios 1 and 2 need no seed at all.** The failure happens inside the
client's own simulation check, before any signature is requested
(`@x402/stellar` 2.34.0 `exact/client/index.js:291` / `:327`); the capture hands
the scheme a signer that throws if it is ever called, so reaching the error is
itself the proof. `X402_LENS_EXAMPLE_SEED` is only read by
`examples/broken/src/seed.ts`, only from the environment (the name is in
`.env.example`, no value is), and when it is unset the scripts print which
variable they need instead of crashing.

Both receipt header names are read — v2 `PAYMENT-RESPONSE` and v1
`X-PAYMENT-RESPONSE` — and neither is ever written by anything here
(`packages/core/src/headers.ts`, 9 tests).

```bash
pnpm -C examples/broken test      # fixture-driven, always in CI, no network
pnpm -C examples/broken capture   # re-record the scenarios (network + testnet)
pnpm -C examples/broken demo      # diagnose the fixtures, file them in a store
```

`capture` is the only command here that touches the network and it is not part
of `pnpm verify`; `test` and `demo` read the recorded fixtures.


### The explorer

A local page over the trace store: a list of traces newest first, filterable by
outcome, and a detail view that renders the six spec stages as a pipeline.

```bash
pnpm -C examples/broken demo            # writes records/examples-broken.sqlite
pnpm -C packages/explorer start         # http://127.0.0.1:4319/
pnpm -C packages/explorer start records/examples-broken.sqlite 5000
```

It is a viewer and only a viewer:

- **Binds `127.0.0.1`, never `0.0.0.0`.** There is no flag to change that, so
  there is nothing to expose by accident (`src/server.ts`, `bindHost()`).
- **Opens the database `readonly: true` with `fileMustExist: true`.** SQLite
  itself refuses writes on the handle; a test reaches past the API on purpose and
  asserts the `INSERT` throws `readonly`. The package contains no `INSERT`,
  `UPDATE` or `DELETE`.
- **Answers GET and HEAD only.** `POST`/`PUT`/`PATCH`/`DELETE` get 405 with
  `Allow: GET, HEAD`.
- **Escapes everything.** No `dangerouslySetInnerHTML`, no `innerHTML`, no
  `insertAdjacentHTML` — enforced by an eslint `no-restricted-syntax` rule and by
  a source-level test, and there is no CSS-in-JS or templating layer to route
  around it. A hostile `traceId` in the store renders as text.
- **Makes no outbound request.** No font, no script, no stylesheet fetch; the
  only external URL it builds is the stellar.expert link for a transaction hash
  that is already in the record, and only when the hash is a real 64-character
  hex hash.

Three things it must not blur, and does not:

| | how it shows |
| --- | --- |
| `settlement_pending` vs `failed` | different badge colour **and** different words: "settlement_pending — not settled yet" vs "failed". A pending payment is never styled as a failed one. |
| `retryable` | written out on every attempt: "retryable: no" / "retryable: yes". |
| `traceCorrelation: "parameters"` | a visible banner on the detail view saying the trace was grouped by parameters alone and that two separate payments with the same parameters would appear as one payment with multiple attempts. |

The condition sentence is rendered exactly as the engine produced it. The
explorer adds no advice and no command — the word "remediation" does not appear
in it, and the UI has no text that suggests an action.

**One caveat, recorded rather than hidden.** The store's writer checkpoints its
WAL and leaves no sidecars on close; a *readonly* reader cannot checkpoint,
because checkpointing writes. Opening `records/examples-broken.sqlite` in the
explorer therefore recreates `-shm`/`-wal` next to it and leaves them behind.
`packages/explorer/test/store-reader.test.ts` asserts exactly that, so the
behaviour is documented instead of surprising. Both files are in `.gitignore`.

## Where we differ from the spec

**Read-only, restated precisely.** The lens never signs and never broadcasts to
Stellar. `x402_submit` forwards a payload the caller already signed, and that can
settle a real payment — so "never submits" as §3 phrases it is not accurate
about this tool. What is accurate is the sentence above, and it is the one used
in the tool description, the README and the spec notes.

1. **`x402_pay` is `x402_submit`.** §11 names a tool that would attempt a
   payment through the lens; §3 forbids signing. The SDK has no path that builds
   a payload without a signer, so the tool forwards a payload signed outside the
   lens and diagnoses the reply. It never retries automatically: a resubmission
   is the caller's decision, made with the `Diagnosis` in hand.
   `docs/SDK_NOTES.md` §6.
2. **`retryable` describes a new payment only — deliberate deviation from
   `BUILD_SPEC.md:133`.** The spec says `settlement_pending` is retryable
   ("Wait and re-check"). This tool reports `outcome: "settlement_pending",
   retryable: false`, because while a broadcast hash is unresolved a *new*
   payment risks paying twice. The instruction the spec wants is kept, in the
   `condition` sentence ("…the outcome is unknown until that hash resolves")
   and in the distinct `settlement_pending` outcome the explorer renders.
   `docs/SDK_NOTES.md` §8.
3. **The third outcome is `settlement_pending`, not `pending`.** `BUILD_SPEC.md`
   uses both spellings (`:79` the type sketch, `:179` the prose). One state, one
   name. `docs/SDK_NOTES.md` §10.
4. **Successes carry `cause: null`.** The closed `Cause` set is exactly the
   spec's fifteen; there is no `none` member and no
   `settled_but_reported_failed` member. A payment that went through has
   `outcome: "ok"` and `cause: null`; a payment the ledger recorded as
   successful while the facilitator reported failure has
   `evidence.facilitatorContradictedLedger: true`, the raw code in
   `evidence.facilitatorReason`, and a condition sentence to match.
   `docs/SDK_NOTES.md` §7.
5. **`settle_exact_stellar_transaction_submission_retryable` maps to
   `facilitator_unreachable`.** The spec's closed set has no member for Soroban
   RPC `TRY_AGAIN_LATER`. The mapping is our choice, recorded in
   `docs/SDK_NOTES.md` §11; the raw code stays in the evidence.
6. **`spend_cap_exceeded` is a client refusal, matched by message text.**
   `@x402/stellar` 2.34.0 types only two errors the lens cares about
   (`TrustlineMissingError`, `InsufficientBalanceError`). A spend-controls
   refusal comes from `@x402/core` as an untyped `Error`, so the lens matches one
   message prefix — a version-bound string copy. If the wording ever changes the
   match stops and the throw falls back to `unknown` with `name` and `message`
   preserved in the evidence. `docs/SDK_NOTES.md` §13.
7. **An unrecognised client exception is `unknown`, never `no_trustline`.**
   Guessing the commonest cause from a throw nobody recognised would assert
   something about an account that was never observed. A regression test asserts
   that no input other than the two typed names can produce `no_trustline`.

Each of these is repeated in the "not done / known gaps" section before
submission, as §15 asks.

## Commands

```bash
pnpm install
pnpm verify     # format, lint, typecheck, test, secret-scan

pnpm -C examples/broken test      # the three scenarios, from recorded fixtures
pnpm -C examples/broken capture   # re-record them (network; not in CI)
pnpm -C examples/broken demo      # diagnose them and file the traces

X402_LENS_LIVE=1 pnpm -C packages/probes test   # opt-in testnet probe tests

pnpm -C examples/broken demo      # file the three scenarios in a store
pnpm -C packages/explorer start   # browse them at http://127.0.0.1:4319/
```

`pnpm verify` never touches the network: the scenario tests and the probe tests
read recorded fixtures, and the only network-capable commands (`capture`,
`X402_LENS_LIVE=1`) are opt-in and off in CI.
