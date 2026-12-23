# x402-lens

**x402-lens is a read-only diagnostic layer for x402 payments on Stellar: it
tells you why a payment failed, from the ledger, instead of repeating what the
facilitator said.**

What is arranged in this repository, in one line: the facilitator reply in the `ledger-success-facilitator-failed` scenario and the whole `no-payment-response` scenario are constructed here, and every other value in the fixtures, the trace store and the explorer was read from real Horizon response data.

Why that matters: `@x402/stellar` 2.34.0 answers `settle_exact_stellar_transaction_failed`
for a transaction that is still pending *and* for one the ledger then recorded as
`SUCCESS`. An agent that believes "failed" pays twice. x402-lens reads the ledger
first and reports `outcome: "ok", retryable: false` when the money already moved.

Three surfaces, one diagnosis: **MCP tools for agents**, a **local explorer**
over the trace store, and a **public web explorer** that needs nothing installed
— paste a Stellar transaction hash and see the same six-stage pipeline as far
as the ledger can speak to it.

```bash
pnpm install && pnpm -C examples/broken demo   # four broken payments, diagnosed
pnpm -C packages/explorer start                # http://127.0.0.1:4319/
pnpm -C apps/web build && pnpm -C apps/web serve   # the public page, locally
pnpm verify                                    # format, lint, typecheck, test, secret-scan
```

The public explorer is deployed at **https://x402-lens.vercel.app** — a static
build of `apps/web/dist`, imported from this repository by Vercel.

Demo video: _placeholder — link to be added when the recording is published._
(`pnpm -C demo record` rebuilds it locally; see [Recording the demo](#recording-the-demo).)
See [`docs/SDK_NOTES.md`](docs/SDK_NOTES.md) for the reconciliation with
`@x402/stellar` 2.34.0. CI runs on GitHub Actions — the latest green run is
[run 51342154090](https://github.com/Zedit42/x402-lens/actions/runs/51342154090),
at `5452811` (60 s, 21 steps); the numbers in this README are local measurements
on macOS, not CI output.

## How to run

Node **22.12 or newer** (`engines.node`) and pnpm **10.13.1** (`packageManager`).
Nothing else is installed at this level: no database server, no browser, no
account.

```bash
pnpm install                                  # workspace install, no network at runtime
pnpm -C examples/broken demo                  # THE demo: four payments, diagnosed
pnpm -C packages/explorer start               # browse the traces: http://127.0.0.1:4319/
pnpm -C apps/web build && pnpm -C apps/web serve   # the public page on loopback
pnpm verify                                   # format, lint, typecheck, test, secret-scan
```

The live public explorer needs no install at all: **https://x402-lens.vercel.app**.

Environment variables are **names only** in [`.env.example`](.env.example) — no
values are committed anywhere: `X402_LENS_NETWORK`, `X402_LENS_HORIZON_URL`,
`X402_LENS_RPC_URL`, `X402_LENS_FACILITATOR_URL`, `X402_LENS_TIMEOUT_MS`,
`X402_LENS_CACHE_TTL_MS`, `X402_LENS_STORE_MAX_TRACES`,
`X402_LENS_STORE_MAX_AGE_HOURS`, `X402_LENS_EXPLORER_HOST`,
`X402_LENS_EXPLORER_PORT`, `X402_FACILITATOR_URL` (read only by `examples/pay`)
and `X402_LENS_DB` (read only by the MCP stdio entry), and
`X402_LENS_EXAMPLE_SEED` (read only by `examples/broken`, only when a scenario
has to sign; scenarios 1 and 2 do not).

The network-capable checks are opt-in and never run in CI:

```bash
X402_LENS_LIVE=1 pnpm -C packages/probes test   # the probe tests against testnet
pnpm -C examples/broken capture                 # re-record the scenarios
pnpm bench --live                               # timings that include testnet reads
pnpm -C examples/pay pay                        # OUR one testnet payment (see below)
pnpm -C demo our-payment                        # diagnose our payment, no network
```

`examples/pay` is the only package that signs, and it signs **testnet only**:
`Keypair.random()` in memory, friendbot, one localhost 402, the official
`@x402/stellar` client, and the public x402.org facilitator. It has already run
once; running it again makes a new payment, which is why nothing in the demo or
the tests calls it.

## Who it is for

- **Agent developers** whose x402 client got "failed" back and who need to know,
  before paying again, whether the money already moved.
- **x402 resource servers** that want to answer "did this settle?" from the
  ledger rather than from a facilitator's reply.
- **Facilitator operators** whose clients report `settle_exact_stellar_transaction_failed`
  for settlements the ledger recorded as `SUCCESS`, and who need that gap visible.

## Verify on Stellar

Everything this repository cites from the chain can be checked yourself. Account
addresses and hashes are linked to [stellar.expert](https://stellar.expert); the
lens builds the same links (`/explorer/testnet/…` or `/explorer/public/…`,
chosen by the network the lookup answered on).

| what | where | on stellar.expert |
| --- | --- | --- |
| the x402-shaped transfer used as the ledger case | `e1428dc4e464e8dd7197b74e998a2c57745d70b690363824b1eb8fa16ef07cb2` (testnet, ledger 6389637, 1.0000000 XLM) | <https://stellar.expert/explorer/testnet/tx/e1428dc4e464e8dd7197b74e998a2c57745d70b690363824b1eb8fa16ef07cb2> |
| its payer (authorization entry address) | `GAUVRPKPQBL2S64JS32M3E2RZIXPCT5XNIKZR2GEYHTHG5VIEGC7GWGO` | <https://stellar.expert/explorer/testnet/account/GAUVRPKPQBL2S64JS32M3E2RZIXPCT5XNIKZR2GEYHTHG5VIEGC7GWGO> |
| its payee, and its transaction source (also the fee account: no fee bump) | `GAAXKBJDUEHU5GHMIP3XYAZZFTV7K6X3DF6AD2BHVUZPOAI5WDD5KYU5`; `GBW27SEQMS7FM7TRJAOYYQGAVVJQ2SCLZSECEDMPTOEQCC4QARX26BTG` | <https://stellar.expert/explorer/testnet/account/GAAXKBJDUEHU5GHMIP3XYAZZFTV7K6X3DF6AD2BHVUZPOAI5WDD5KYU5> |
| the SEP-41 transfer whose payer sent it itself | `8eaa21fb1f8dd0cebeb05bccfdc17ab2a6afdee3093804f54f6771f372530d8c` (testnet, ledger 6384091) | <https://stellar.expert/explorer/testnet/tx/8eaa21fb1f8dd0cebeb05bccfdc17ab2a6afdee3093804f54f6771f372530d8c> |
| the same shape with a fee bump | `b186caccbd4941c971442337aab30e0264f432862a1c9e1a695e36ffbfba5aef` (testnet, ledger 6384079) | <https://stellar.expert/explorer/testnet/tx/b186caccbd4941c971442337aab30e0264f432862a1c9e1a695e36ffbfba5aef> |
| the contract call that is not a transfer | `7eb6ac0c795412c6497f7b334ec72fecdfc500a55e01313fca94694e01cf095d` (testnet, ledger 6371586) | <https://stellar.expert/explorer/testnet/tx/7eb6ac0c795412c6497f7b334ec72fecdfc500a55e01313fca94694e01cf095d> |
| the accounts the two pre-signing scenarios fail on | `GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7`, `GA222IF5CAODCVDK7IAACYHQDDERQFZXF66QYIXJ7S347HC3EPWEWLWO` | <https://stellar.expert/explorer/testnet/account/GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7> |

**None of these transactions are ours.** They were found by scanning public
Horizon for operations with the x402 shape; who made them and why is not known
to this repository. They are cited as examples, not as our own settlements — see
"Ours, a real x402 payment" below for the one transaction this project did make.

What is **arranged** (constructed here, not observed) is marked everywhere it
appears: the facilitator reply in the ledger case, the `no-payment-response`
scenario, and nothing else.

## Ours, a real x402 payment

One transaction in this repository is ours, and it is the only one:

| what | value | on stellar.expert |
| --- | --- | --- |
| transaction | `f50379e33c3a3d25230cf111caa2d3712c017de12f5a667a061760f8b9f99df7` (testnet, ledger 6401382, `successful: true`) | <https://stellar.expert/explorer/testnet/tx/f50379e33c3a3d25230cf111caa2d3712c017de12f5a667a061760f8b9f99df7> |
| payer | `GBG37BBWP7LBNNHDD5NEDVV7QNRQCHEJOZFLZI2DMZN6O7NYV6C3TX4L` | <https://stellar.expert/explorer/testnet/account/GBG37BBWP7LBNNHDD5NEDVV7QNRQCHEJOZFLZI2DMZN6O7NYV6C3TX4L> |
| payee | `GCNMGODQUJAEU66AF2ZQZHPGNJVAUTGEQE3G3T5B2OLPLH5HPFZKE5PS` | <https://stellar.expert/explorer/testnet/account/GCNMGODQUJAEU66AF2ZQZHPGNJVAUTGEQE3G3T5B2OLPLH5HPFZKE5PS> |
| asset | XLM, the native contract `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` | — |
| amount | `1000000` stroops = **0.1000000 XLM** | — |
| fee | paid by a sponsor: the settlement is a fee-bump transaction whose source is the facilitator's account, not the payer's | — |

We created this one ourselves: `examples/pay` generates a throwaway key with
`Keypair.random()` **in memory**, funds it through friendbot, serves one
resource on `127.0.0.1` that answers `402`, signs the payment payload with the
official `@x402/stellar` client, and lets the public x402.org Stellar testnet
facilitator verify and settle. The seed is never written, printed, logged or
committed; only the two public keys and the hash appear anywhere. It is the
contrast with everything else in this repository, where the transactions are
strangers' and the facilitator replies are arranged.

This is the payment the public page calls **"Looks like an x402 exact payment"**
with all four conditions holding, and it is the fifth row of the page's example
list, labelled *"ours, a real x402 payment"*. The same hash asked of the local
explorer and of the MCP tool gives the same verdict (`outcome: "ok"`,
`retryable: false`, `facilitatorContradictedLedger: false`). The transaction
record the page reads is `apps/web/test/fixtures/tx-ours.json`, saved once from
Horizon and never regenerated: the payment is not re-run to refresh it.

What was **observed** for this payment: the facilitator's `/verify` returned
`isValid: true`, `/settle` returned `success: true` with this hash, and Horizon
answers `successful: true` for it. What was **not** kept: the resource server's
`PAYMENT-RESPONSE` header beyond its `success` field. So the receipt shown beside
this transaction in a diagnosis is the ledger's own resolution, not a stored
header — the arranged header belongs to the `e142…` example and to nothing else.

## Layout

```
packages/core/     diagnosis engine, types. No I/O, no server, no SDK.
packages/probes/   read-only Soroban RPC reads: account, trustline, balance
packages/mcp/      three MCP tools. Never signs, never holds a key.
packages/store/    append-only trace store. SQLite via better-sqlite3, plus an
                   in-memory implementation under the same contract tests.
packages/explorer/ local, read-only web view of the store. Binds 127.0.0.1 only.
packages/ui/       shared render primitives: escaping, stroop formatting, the
                   six-stage pipeline, the outcome/retryable wording. Both UIs.
apps/web/          the public, static web explorer. No backend, no dependencies
                   to install: a hash in, the ledger's answer out.
docs/SDK_NOTES.md  what the SDK actually does, with source quotes
examples/pay/      the one package that signs: our own testnet payment. Not
                   imported by packages/ or apps/ (isolation test).
AGENTS.md          the MCP config, the three tools' inputs and outputs, and how
                   to read retryable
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

Each tool names its input and output shapes in `packages/mcp/src/schema.ts`, and
the schemas are the ones the server validates against:

| tool | input | output |
| --- | --- | --- |
| `x402_diagnose` | `requirements` (amount in stroops, asset, payTo, network, payer), `http` (status, receipt header name), `clientException` (name, message, account), `facilitator` (kind, success/invalidReason/errorReason, errorMessage, transaction, extra), optional `resolution`, optional `paymentPayload` | `Diagnosis` |
| `x402_submit` | `facilitatorUrl`, `endpoint` (`verify` \| `settle`), `paymentPayload` (a payload signed outside the lens), `paymentRequirements`, `requirements`, `resource` | `Diagnosis` plus `resource` |
| `x402_trace` | `traceId` | `traceId` and every attempt, oldest first, each with its `sequence`, `recordedAt` and `Diagnosis` |

All three refuse a Stellar secret seed in any field before doing anything else,
and all three return `structuredContent` shaped like `Diagnosis` — a stringified
Diagnosis is never the result.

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

## The broken scenarios

`examples/broken` is the demo, and the only package in this repository that may
sign: it is the only importer of `@x402/stellar`'s client. Nothing under
`packages/` can import it — an eslint rule
(`@typescript-eslint/no-restricted-imports`) refuses the import, and the same
rule set refuses signing primitives inside the packages.

| scenario | where it comes from | what fails | result |
| --- | --- | --- | --- |
| `missing-trustline` | **real testnet**, ledger 6371468 | `TrustlineMissingError` before signing | `failed` / `no_trustline` |
| `insufficient-balance` | **real testnet**, ledger 6371468 | `InsufficientBalanceError` before signing | `failed` / `insufficient_balance` |
| `no-payment-response` | **arranged** — local stub resource server | 402 with neither receipt header | `failed` / `payment_response_missing` |
| `ledger-success-facilitator-failed` | **real testnet transaction, ledger 6389637**, with an **arranged facilitator reply** | facilitator says `settle_exact_stellar_transaction_failed`, ledger recorded the hash `SUCCESS` | `ok` / `cause: null`, `retryable: false` |

**Two of the four are arranged, and both say so in their fixture.**
`no-payment-response` is a constructed state: its fixture says
`"source": "stub-resource-server"` and `"realTestnet": false`. A well-behaved
facilitator always echoes `PAYMENT-RESPONSE`, so a capture of this failure from
a real one is not possible; the script starts a local HTTP server that answers
402 and withholds the header. The fixture is not passed off as a capture.

`ledger-success-facilitator-failed` is the case the tool exists for, and it is
the only scenario whose *outcome* is not a failure. Its ledger side is a real
testnet transaction with the x402 exact shape:
`e1428dc4…6ef07cb2`, ledger 6389637, 1.0000000 XLM, a SEP-41 transfer whose
payer (`GAUVRPKP…`) is not the transaction's source, whose authorization entry
names that payer, and whose root invocation has no sub-invocations. Its
**facilitator reply is arranged**: no facilitator is known to have reported a
failure for this transaction, and the header was constructed for the demo. The
fixture says both in one line — *"Real x402-shaped settlement on testnet. The
facilitator reply is arranged."* — records `"source": "arranged-ledger-lookup"`
and `"realTestnet": true` (the ledger half is real), and carries the
caller-supplied `resolution`. Drop that resolution and the same reply diagnoses
as `settlement_pending` with `retryable: false` — an assertion in the test suite.

**The transaction is not ours.** `e1428dc4…` was found by scanning Horizon for a
transfer with the x402 shape; who made that payment, and why, is not known to
this repository. It is cited as an example, not as our own settlement.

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

## The public explorer

`apps/web` is a static page. Paste a Stellar transaction hash and it shows the
same six-stage pipeline the local explorer shows, as far as the ledger can speak
to it.

```bash
pnpm -C apps/web build      # writes apps/web/dist: index.html, 404.html, bundle.js
pnpm -C apps/web serve      # http://127.0.0.1:4399/
```

**What it does.** Two Horizon reads, both `GET`: `horizon-testnet` first, then
`horizon.stellar.org` if testnet does not know the hash, and the page says which
one answered. A 3-second `AbortController` deadline per request. The envelope is
decoded in the browser by a minimal XDR reader — the Stellar SDK is not in the
bundle at all — to find an `invokeHostFunction` calling SEP-41
`transfer(from, to, amount)`, the accounts around it and the fee payer.

**What it cannot show.** The chain records the settlement and nothing else. Of the
six stages, only `confirm` is visible; `challenge`, `sign`, `verify`, `settle`
and `deliver` happen off-chain and are rendered grey and labelled **"not
observable from the ledger"** rather than filled in from the outcome. Nothing is
inferred for a stage nobody observed.

**The x402 detection is a shape rule, not a verdict.** Four conditions, taken
from the facilitator's own verification
(`@x402/stellar` 2.34.0 `dist/cjs/exact/facilitator/index.js:475-716`): the call
is `transfer` with three arguments; `transfer.from` is **not** the transaction's
own source (a facilitator builds the settlement from its own account and the
payer only authorizes the invocation); an authorization entry names the payer as
the address that signed; and the root invocation carries no sub-invocations.
A transaction that meets all four gets "Looks like an x402 exact payment" and
"does not confirm an x402 payment was made". A SEP-41 transfer that fails one of
them gets **"transfer, not x402-shaped"** with the failed condition named, its
facts, and **no diagnosis**. Anything else gets "This transaction does not look
like an x402 exact payment on Stellar" and no diagnosis.

**The case it exists for.** Paste a `PAYMENT-RESPONSE` (or `X-PAYMENT-RESPONSE`)
value in the second box and it is handed to core's `diagnose()`. If the receipt
says failed and the ledger says successful, the page shows the banner: *"This
payment settled. Do not retry."* That verdict is `evidence.facilitatorContradictedLedger`
from the engine — the web page does not carry its own copy of the rule.

**Your input stays in your browser.** There is no backend. The header value is
never put in the URL, never written to `localStorage` or `sessionStorage`, and
never sent anywhere but the two Horizon origins in the CSP. The shareable link is
`/tx/<hash>` and carries nothing else. No analytics, no telemetry, no third-party
script, no font CDN, no image from anywhere.

**It refuses what it should not hold.** A secret seed is recognised by the
shared CRC16 strkey test and refused with a sentence that echoes nothing back,
and **no request is made**. A pasted signed payload or raw envelope is refused
with "Signed payloads are payment authorizations. This tool never accepts them."

**Its limits are the ledger's.** Public Horizon is rate-limited and not an
archive — a hash that is not found says "not found on testnet or mainnet", which
is not a statement about any payment, and a timeout or a 5xx says
"indeterminate", which is never reported as `failed`. There is no
`localStorage`, no history, no search beyond the one hash you paste.

**The page is tested in a real browser.** `pnpm -C apps/web test:e2e` serves
`dist/` on loopback, answers every Horizon request from the recorded fixtures, and
drives Chromium through the five examples, the arranged ledger case, a receipt
pasted through the form, the seed refusal (asserting the seed is not echoed back)
and a phone-width viewport. Ten screenshots are written to `demo/out/e2e/`
(gitignored). This is what proves
the shipped document loads its bundle under the CSP it ships with: a blocked
script would leave `#app` empty and fail the first assertion.

**The examples** are five real testnet transactions, each labelled with what it
is: `7eb6ac0c…` is a contract call to `trade` (not an x402 payment);
`e1428dc4…` has the x402 exact shape and carries the badge "x402 shape";
`8eaa21fb…` and `b186cacc…` (the second with a fee bump) are SEP-41 transfers
whose payer sent the transaction itself, and carry the badge "transfer, not
x402-shaped"; and `f50379e3…` is **ours** — the one real x402 payment this project
made on testnet, badge "ours, a real x402 payment" (see "Ours, a real x402
payment" above). Matching the shape confirms nothing about whether an x402 payment
was made. The ledger case's header is **arranged** — constructed for the demo,
and no facilitator is known to have reported a failure for this transaction —
and the word appears only for the example, never for a value a user pastes. When
`?example=header` is opened the page says so twice: a strip above the banner
reads "Example: the facilitator reply below is arranged. The ledger record is
real.", the banner itself says "The receipt says the facilitator reported a
failure …", and the receipt heading reads "Example receipt (arranged)". A
receipt typed into the form is headed "Receipt you supplied" and the page does
not use the word arranged at all — the same receipt, the same banner, no
provenance claim.

The page names the two native asset contract ids it knows (`SDK_NOTES` §33), so a
transfer of the native asset reads "XLM (native)" and "1.0000000 XLM (10000000
stroops)". Any other contract keeps its id and is given no unit.

**A receipt for another transaction is not compared.** A `PAYMENT-RESPONSE`
value carries the hash of the transaction it answers for. If that hash is not
the one on the page, the receipt is dropped before anything is compared: no
banner, no cause taken from it, no pipeline stage built from it — and a sentence
of its own says so, naming the hash the receipt carried (shortened):
*"This receipt is for a different transaction (e1428d…f07cb2). It was not
compared."* For the same reason `?example=header` is honoured only at the one
hash the arranged receipt belongs to (`e1428dc4…`); opened at any other hash the
parameter is ignored and no receipt section is drawn at all, rather than a
section saying a receipt was expected. `SDK_NOTES` §34.

## Where we differ from the spec

Every deliberate difference is listed here in one place, because a reviewer
should not have to hunt through [`docs/SDK_NOTES.md`](docs/SDK_NOTES.md) to find
them. Each line names what the spec says, what this build does, and why. The
"§" references are to `BUILD_SPEC.md` unless they point at a numbered
`SDK_NOTES` section.

**Read-only, restated precisely.** The lens never signs and never broadcasts to
Stellar. `x402_submit` forwards a payload the caller already signed, and that can
settle a real payment — so "never submits" as §3 phrases it is not accurate about
this tool. What is accurate is the sentence above, and it is the one used in the
tool description, the README and the spec notes.

1. **`x402_pay` is `x402_submit`.** §11 names a tool that would attempt a payment
   through the lens; §3 forbids signing. The SDK has no path that builds a
   payload without a signer, so the tool forwards a payload signed outside the
   lens and diagnoses the reply. It never retries automatically: a resubmission
   is the caller's decision, made with the `Diagnosis` in hand. `SDK_NOTES` §6.
2. **`retryable` describes a new payment only — deliberate deviation from
   `BUILD_SPEC.md:133`.** The spec says `settlement_pending` is retryable ("Wait
   and re-check"). This tool reports `outcome: "settlement_pending",
   retryable: false`, because while a broadcast hash is unresolved a *new*
   payment risks paying twice. The instruction the spec wants is kept, in the
   `condition` sentence ("…the outcome is unknown until that hash resolves") and
   in the distinct `settlement_pending` outcome the explorer renders. `SDK_NOTES`
   §8.
3. **The third outcome is `settlement_pending`, not `pending`.** `BUILD_SPEC.md`
   uses both spellings (`:79` the type sketch, `:179` the prose). One state, one
   name. `SDK_NOTES` §10.
4. **Successes carry `cause: null`.** The closed `Cause` set is exactly the
   spec's fifteen; there is no `none` member and no `settled_but_reported_failed`
   member. A payment that went through has `outcome: "ok"` and `cause: null`; a
   payment the ledger recorded as successful while the facilitator reported
   failure has `evidence.facilitatorContradictedLedger: true`, the raw code in
   `evidence.facilitatorReason`, and a condition sentence to match. `SDK_NOTES`
   §7.
5. **`settle_exact_stellar_transaction_submission_retryable` maps to
   `facilitator_unreachable`.** The spec's closed set has no member for Soroban
   RPC `TRY_AGAIN_LATER`. The mapping is our choice, recorded in `SDK_NOTES` §11;
   the raw code stays in the evidence.
6. **`spend_cap_exceeded` is a client refusal, matched by message text.**
   `@x402/stellar` 2.34.0 types only two errors the lens cares about
   (`TrustlineMissingError`, `InsufficientBalanceError`). A spend-controls refusal
   comes from `@x402/core` as an untyped `Error`, so the lens matches one message
   prefix — a version-bound string copy. If the wording ever changes the match
   stops and the throw falls back to `unknown` with `name` and `message`
   preserved in the evidence. `SDK_NOTES` §9, §13.
7. **An unrecognised client exception is `unknown`, never `no_trustline`.**
   Guessing the commonest cause from a throw nobody recognised would assert
   something about an account that was never observed. A regression test asserts
   that no input other than the two typed names can produce `no_trustline`.
   `SDK_NOTES` §13.
8. **Two spec causes are unreachable in this SDK version.**
   `auth_entry_expired` and `auth_entry_mismatch` are both in the spec's set and
   both in the cause table, and neither can be produced by `@x402/stellar`
   2.34.0: the only expiration check is an upper bound
   (`invalid_exact_stellar_signature_expiration_too_far`), and there is no code
   for "the auth entry does not match the payment" at all. The spec itself has no
   observation row for the second one. They are documented, not wired up.
   `SDK_NOTES` §12, §14.
9. **The probe reads contract state, not the classic trustline record.**
   `@x402/stellar` 2.34.0 moves a SEP-41 asset by calling
   `transfer(from, to, amount)` on the asset contract, so the balance the
   facilitator can see is the contract's `balance(account)` — read here with
   `simulateTransaction`, whose diagnostic event carries the same two strings the
   SDK's own client matches on. No Horizon account lookup is used for the
   balance. `SDK_NOTES` §16.
10. **`settlementWindow` is carried but never read.** The field exists on
    `Exchange` because a hash that the ledger does not report needs a window to
    interpret, and the type is where that belongs. No rule reads it today, and no
    code path was added for it. `SDK_NOTES` §17.
11. **Probes are injected, and an indeterminate probe is never a finding.**
    `diagnose()` takes a `LedgerProbes` implementation rather than fetching
    anything itself, which is what keeps `packages/core` at zero network
    imports. A probe that times out or answers 5xx becomes a null snapshot plus
    the raw reason in the evidence, and the outcome is `unknown` — never
    `no_trustline` or `insufficient_balance`. `SDK_NOTES` §18.
12. **A Stellar secret seed is refused at the tool boundary.** §10 says "handle
    keys securely"; this build does not handle keys at all. Every tool input is
    scanned for a valid strkey seed (CRC16 checked) before anything else runs,
    the refusal names the field and never the value, and the store runs the same
    gate before a write. `SDK_NOTES` §20.
13. **`traceId` includes the signed payload's digest.** Five parameter fields
    alone collide: two separate payments with the same payer, payee, asset and
    amount would look like one payment with two attempts. The digest separates
    them and is stable across a settle retry because `@x402/core` re-sends the
    same payload object. With no payload the id falls back to the five fields and
    `evidence.traceCorrelation` says `"parameters"` — a visible, tested limit
    rather than a silent one. `SDK_NOTES` §21, §25.
14. **Results are structured content, with one schema bound to the type.**
    §11 asks for structured content; a compile-time assertion ties the zod schema
    to `Diagnosis`, so the schema cannot drift from the type without `tsc`
    failing. `SDK_NOTES` §22.
15. **A payee finding no longer outranks a payer finding.** When both accounts
    lack a trustline the cause names the payer — the transfer is blocked at the
    sender, and sending an agent to the payee would be the wrong address — while
    `evidence.payeeAccount` and `evidence.payeeTrustlineExists` keep the payee's
    finding visible in the same object. `SDK_NOTES` §23.
16. **Retention drops whole traces; it does not edit a record.** Append-only is
    kept at the record level: no `UPDATE` appears anywhere in the store, and the
    only `DELETE` removes every attempt of the oldest payments as a unit. Age,
    count and byte limits are enforced on each `append()`, so an unattended store
    bounds itself. `SDK_NOTES` §24, §26.
17. **`examples/broken` is the only signing code, and a lint rule keeps it
    there.** No package can import it, and no package may import a signing
    primitive. One grep criterion was narrowed: `Keypair.fromPublicKey` is
    allowed because it only encodes an account id into XDR and cannot sign;
    `Keypair.fromSecret`, `Keypair.random`, `.sign(`, `signAuthEntries`,
    `sendTransaction` and `submitTransaction` are all refused. `SDK_NOTES` §27.
18. **The explorer is a dependency-free renderer, not a React app.** The spec
    names no framework for it, so it is plain string rendering plus `node:http`,
    which keeps the HTML-injection surface small. `react/no-danger` does not
    apply; the same guarantee is enforced by an eslint `no-restricted-syntax`
    rule and by a source-level test. It binds `127.0.0.1` with no flag to change
    that, opens the store `readonly: true`, and answers GET/HEAD only.
    `SDK_NOTES` §28.
19. **Evidence carries six fields the spec's list does not name:**
    `payeeAccount`, `payeeTrustlineExists`, `paymentDigest`, `traceCorrelation`,
    `facilitatorExtra` and `facilitatorContradictedLedger`. Each one is a fact
    the engine observed and would otherwise have to drop; none of them is a
    cause, and none of them changes the closed fifteen.
20. **The public web explorer is a static page whose detection is a shape
    match.** §11 asks for a UI; the spec names no framework and no hosting, and
    `apps/web` is a dependency-free static build (esbuild, one bundle) that reads
    public Horizon from the browser with no backend and no server of ours. It
    cannot observe the off-chain stages, so `ledgerPipelineFor` renders them
    `not_observable` rather than filling them from the outcome, and an x402
    verdict is only reached when a receipt is pasted — otherwise the page says
    the transaction *matches the SEP-41 transfer shape* and does not confirm a
    payment. `SDK_NOTES` §29.
21. **The render primitives live in `@x402-lens/ui`, not in the explorer.**
    The spec describes one explorer; this build has two UIs showing the same
    six-stage picture, so `format`, `pipeline`, `labels` and `shell` were moved
    into a shared package to keep one stylesheet, one stroop formatter and one
    set of outcome/`retryable` words, instead of two copies that can drift.
    The explorer's tests assert the two packages export the same functions.
    `SDK_NOTES` §29.
22. **`escapeHtml` is the only markup boundary in both UIs, and the public page
    has exactly one `innerHTML` sink, marked in `app.ts`.** §5's requirement is
    "no `dangerouslySetInnerHTML`"; the public page needs the DOM written once,
    so the sink is a single line with an eslint-disable naming it and the eslint
    block refuses every other `innerHTML`, `outerHTML` and `insertAdjacentHTML`
    in `apps/web/src`. Every header-derived string is escaped (a receipt field
    carrying `<img onerror>` is asserted to render as text) and the shipped CSP
    is `script-src 'self'` with `connect-src` limited to the two Horizon origins.
    `SDK_NOTES` §30.
23. **A transaction hash, not a signature, is the public page's unit of work,
    and the page never signs or submits.** §3/§11 are written for the store-backed
    vista; the public page has no store and takes a hash plus an optional receipt
    value. A secret seed is refused before any request, a signed payload is
    refused outright, and the bundle is grepped in CI for six forbidden symbols.
    `SDK_NOTES` §30.

24. **"x402 shape" means four conditions, not "it calls transfer".** §5 asks the
    public page to recognise a payment; the first version treated any single
    SEP-41 `transfer(from, to, amount)` as a shape match and offered two
    payer-sourced transfers as examples. A facilitator builds the settlement from
    its own account (`@x402/stellar` `exact/facilitator/index.js:321`, `:322`), so a
    transfer whose payer IS the transaction source was never an x402 payment. The
    page now applies the four conditions a facilitator's own verification applies
    (`:460`-`:716`): transfer with three arguments, payer not the source, an
    authorization entry naming the payer, no sub-invocations — and says
    "transfer, not x402-shaped" with the failed condition named, showing no
    diagnosis. The examples were re-searched over 20 000 operations of each
    network; `e1428dc4…` is the one positive example, and `8eaa21fb…` and
    `b186cacc…` are now negative examples. `SDK_NOTES` §31.


25. **The page names the two native asset contracts, and labels its example
    receipt as an example.** A SEP-41 transfer names its asset by contract id,
    so the two native ids are constants in `apps/web/src/assets.ts` (checked
    against `Asset.native().contractId()` offline in a probes test) and a
    transfer of one reads "XLM (native)" with the amount as "1.0000000 XLM
    (10000000 stroops)"; an unknown contract gets no ticker. The constructed
    receipt is labelled where the reader looks first — a strip above the banner,
    "The receipt says …" in the banner itself and an "Example receipt
    (arranged)" heading — driven by `?example=header` alone, so a receipt typed
    into the form is never called arranged. `SDK_NOTES` §32, §33.

26. **The page refuses a receipt that names another transaction.** A receipt
    whose `transaction` field is not the hash on the page is not this
    transaction's receipt, so `apps/web/src/evaluate.ts` drops it before the
    comparison: no diagnosis is given it, no banner is raised, and a warning
    names the hash the receipt carried (shortened, escaped). `?example=header`
    is honoured only at `e1428dc4…`; on any other hash the parameter is ignored
    and no receipt section is drawn at all. `SDK_NOTES` §34.

27. **The MCP server has a stdio entry point and one store variable.** §11
    assumes a configured MCP client; `packages/mcp/src/stdio.ts` is the transport
    (`pnpm -C packages/mcp serve`), and `X402_LENS_DB` names the SQLite file it
    files attempts in. Without it the store is in-memory and `x402_trace` sees
    only the current process. Nothing but protocol messages goes to stdout.
    `SDK_NOTES` §35.

28. **`examples/pay` is a package, and it is the only code here that signs.**
    §3 forbids signing in the lens; the one payment this repository makes is a
    separate workspace package that is not imported by `packages/` or `apps/`,
    asserted by `examples/pay/test/isolation.test.ts`, which reads the
    `package.json` and sources of core, mcp, web and explorer and fails if any of
    them names `examples/pay` or reaches a signing call. The key is
    `Keypair.random()` in memory, the network gate refuses any passphrase that is
    not testnet's before a transaction is built, and only the public keys and the
    hash are printed. `SDK_NOTES` §35.

29. **The public page's fifth example is our own payment, and it is named as
    ours.** A label that reads like a fact about a stranger's payment must not be
    printed about our own, so the row carries the badge "ours, a real x402
    payment" and the sentence under the list says which row that is. It is the one
    example where the four-condition shape rule and a real x402 payment agree.
    `SDK_NOTES` §35.

## Measured numbers

Every number below was measured on the machine and runtime named here, with
`pnpm bench` (and `pnpm bench --live` for the numbers that need the testnet),
on 2026-12-22. The script is in the repository — `scripts/bench.ts` — so the
measurement can be repeated rather than taken on trust. Nothing in this table is
an estimate, and anything not measured is listed under **Limits** instead.

**Environment.** macOS 26.4 (Darwin 25.x), Apple M4, Node v22.22.2, pnpm 10.13.1,
LAN/ISP internet for the probe numbers, everything else on the loopback-only
local machine.

| what | how it was measured | result | spec budget |
| --- | --- | --- | --- |
| `diagnose()`, happy path (settled reply, no hash) | 50 batches × 2000 calls, per-call mean; `process.hrtime.bigint()` | median **1.18 µs**, p95 **1.58 µs** (min 1.11, max 1.93) | < 10 ms — met by three orders of magnitude |
| probe calls on the happy path | a probe object that rejects if called, installed on the exchange; 100 diagnoses | **0 calls** | "no probe on the happy path" — met |
| cold probe read, `readAccount` | 12 fresh `LedgerReader`s (empty cache), so the RPC really is hit | median **329.9 ms**, p95 **490.1 ms** (min 322.0, max 490.1) | — |
| `diagnose()` with probes, cold cache | 12 fresh readers through the engine, `simulation_failed` → ledger read | median **322.7 ms**, p95 **422.8 ms** (min 320.1, max 422.8) | — |
| `diagnose()` with probes, warm cache | 100 iterations, one reader, cache inside its 5 s TTL | median **0.01 ms**, p95 **0.02 ms** (max 0.78); **cold p95 422.8 ms** (from the row above) | < 500 ms — met with and without the cache |
| explorer `StoreReader.list()`, 1200 traces | 30 runs over a store with 1200 single-attempt traces | median **1.88 ms**, p95 **2.51 ms** | — |
| explorer `renderList()`, 1200 rows | 10 runs, no pagination | median **1.28 ms**, p95 **1.89 ms** | — |
| explorer `renderTrace()`, 1 attempt | 30 runs | median **0.01 ms**, p95 **0.11 ms** | — |
| store, 1000 `append()`s with retention on every append | single timed loop, default retention | **52.5 ms** total, **0.052 ms** per append; after: 1000 traces, 1000 rows, 1 139 890 bytes of diagnosis text | — |

Notes on the numbers, because the honest reading matters more than the digits:

- The happy-path figure is a per-call **mean over batches of 2000**; a single call
  is below the timer's useful resolution, so batch-of-one readings were noise. The
  median and p95 are across the 50 batch means, not across individual calls.
- Cold probe reads include DNS, TCP and TLS setup against
  `soroban-testnet.stellar.org`. The spread is wide (322–490 ms) because it is
  the public internet; the sample is 12, not a distribution study. An earlier
  single cold sample measured 475 ms; that number is superseded by this one.
- The warm number is a cache hit: the engine resolves the accounts from the
  reader's 5 s TTL cache, so the work is a map lookup and the rule evaluation. It
  is not evidence that a network read is fast.
- The budget is met **without** the cache as well: the cold `diagnose()` p95 is
  422.8 ms (12 samples, one fresh reader each), under the same 500 ms figure. The
  warm row's cache-hit note stands; the cold p95 is the number that does not
  depend on a cache.
- The explorer list is unpaginated, and the numbers above are for 1200 traces.
  That is the honest ceiling of the measurement, not a promise about a store a
  hundred times larger; see Limits.
- The store number is one process writing, single connection, no contention.

## Limits

Stated plainly, because a judge should be able to find these without reading the
source:

- **CI ran for the first time on 2026-12-22**, on GitHub Actions; the latest
  green run is
  [run 51342154090](https://github.com/Zedit42/x402-lens/actions/runs/51342154090),
  at `5452811` (60 s, all 21 steps, including the web build and the bundle grep
  that ship the public explorer). The very first run failed on the `Native module is usable`
  step, because that step required `better-sqlite3` from the repository root
  where pnpm's strict tree does not resolve it; the step now runs from
  `packages/store`, which is the package that declares the dependency. Every
  *performance* figure in this README is still a local measurement on macOS, not
  CI output — CI runs the tests, not the benchmarks.
- **The local explorer has no committed browser test.** Its markup is asserted as
  text by the test suite and by hand over HTTP; `demo/explorer-video.ts` does open
  it in a real Chromium page (that is how the explorer segment is recorded) and
  `pnpm -C packages/explorer test` never launches a browser. The *public* page is
  the one with a Playwright suite against the real build (desktop and mobile),
  which is what proved it loads its bundle under the CSP at all.
- **Vercel deploys through the repository import; no token exists in this shell.**
  The site is live at https://x402-lens.vercel.app and is built by Vercel from
  this repository with no dashboard settings: `vercel.json` declares the static
  build, the output directory, the security headers and the `/tx/<hash>` rewrite,
  and `node scripts/verify-vercel-build.mjs` runs the declared install and build
  commands from the repository root and asserts the output directory and an
  unchanged lockfile. `vercel whoami` finds no credentials here and
  `VERCEL_TOKEN` is unset, so nothing in this repository can deploy or roll back
  on its own — that is a person pressing a button. The live page was driven once
  with Playwright after the deploy (all examples, the unknown-hash page, the
  arranged-header banner and a phone-width viewport), and its `last-modified`
  header was checked to be later than the push.
- **The public page cannot see most of the pipeline.** Of the six stages only
  `confirm` is on the ledger; the other five are marked "not observable from the
  ledger" rather than filled in. An x402 verdict is also out of reach without a
  receipt: the four-condition shape rule is all the page can read, and it says so
  — a transaction that meets it is "x402 shape", not a confirmed payment.
- **Only the two native asset contracts are named.** A transfer of anything
  else is shown with its contract id and no ticker, because guessing one would
  be a claim about an asset the page has never seen. There is no asset list,
  no issuer lookup and no trustline data on the page.
- **The page does not look for sibling transactions.** Two payments with the same
  payer, payee and amount are not searched for or compared on Horizon; the page
  reads the one hash it is given and says nothing about any other.
- **Public Horizon is rate-limited and not an archive.** The page makes up to two
  unauthenticated GETs per lookup with a 3-second deadline each; a slow or
  rate-limited Horizon turns into "indeterminate", never into "failed".
- **The explorer does not paginate.** The list view reads every row and renders
  every trace. 1200 traces measured 1.9 ms to read and 1.3 ms to render on the
  machine above; a much larger store would need a page.
- **A readonly reader leaves `-shm`/`-wal` behind.** The writer checkpoints on
  close and leaves one file; a readonly reader cannot checkpoint, because
  checkpointing writes. A test asserts this so it is documented, and both files
  are in `.gitignore`.
- **Two spec causes are unreachable in `@x402/stellar` 2.34.0.**
  `auth_entry_expired` and `auth_entry_mismatch` are in the closed set and in the
  ruleset, and no input can produce either: the SDK checks only an upper bound on
  the signature's expiration ledger, and has no code for an auth entry that does
  not match the payment. They stay in the table; they are documented as
  unreachable rather than quietly dropped.
- **`traceCorrelation: "parameters"` is a real weakness.** When no signed payload
  was captured, `traceId` is derived from network, payer, payee, asset and amount,
  and two separate payments with those same parameters are indistinguishable —
  they read as one payment with two attempts. The evidence field says so and the
  explorer shows a warning banner, but the ambiguity is not solved.
- **Concurrency beyond two connections in one process is unmeasured.** The store
  sets `busy_timeout = 5000` and a test opens two connections to one file, but
  the multi-process case (the MCP server writing while the explorer reads) has
  not been measured.
- **Two of the four scenarios have arranged parts.** `no-payment-response` is a
  constructed state: a well-behaved facilitator always echoes the receipt header,
  so no real capture of this failure exists, and the fixture records its source
  as a local stub resource server with `"realTestnet": false`.
  `ledger-success-facilitator-failed` has a **real testnet transaction** as its
  ledger half (`e1428dc4…6ef07cb2`, ledger 6389637, 1.0000000 XLM, x402 exact
  shape) and an **arranged facilitator reply**: no facilitator is known to have
  reported a failure for that transaction, and the header was constructed for the
  demo. Its fixture says so ("Real x402-shaped settlement on testnet. The
  facilitator reply is arranged."), sets `"realTestnet": true` for the ledger
  half, and carries the recorded `resolution` the diagnosis rests on. The
  transaction was not made by us: it was found by scanning Horizon, and whose
  payment it is is not known. Only `missing-trustline` and `insufficient-balance`
  are real testnet captures of a client failure (ledger 6371468), and they need
  no seed — the client throws before signing.
- **The OpenZeppelin testnet facilitator returns 401 without an API key**, so
  `examples/pay` settles through the public **x402.org** Stellar testnet
  facilitator (`POST https://channels.openzeppelin.com/x402/testnet/supported`
  answered, verbatim, `{"success":false,"code":401,"error":"Unauthorized"}` —
  no credential is stored here). The endpoint is read from `X402_FACILITATOR_URL`
  so an operator can point `examples/pay` at OpenZeppelin once they have a key.
  x402.org's `/supported` lists `scheme: "exact"` on `stellar:testnet` with
  `areFeesSponsored: true`, which is what made the settlement possible without a
  sponsored account. The payment is real either way: it is a testnet transaction
  the ledger recorded.
- **The one payment we made is a testnet payment with a throwaway key.** The
  payer `GBG37BBW…` was generated in memory, funded by friendbot and abandoned;
  its seed was never written down, so nobody can spend from it again. Nothing
  about that payment is reusable, and it proves the flow, not that a payer with
  real funds would be treated the same way. `example=header` and the arranged
  receipt still belong to `e142…`, not to our own transaction.
- **One branch of the ledger read is untested against the network.**
  `readTransaction` returns `outcome: "unknown"` for a status it does not
  recognise; that path is covered by a mock and has never been seen live.
- **`settlementWindow` is carried but never read**, so a hash the ledger does not
  report is never classified as expired — it stays `settlement_pending`, which is
  the conservative direction.
- **Schema migration beyond `user_version = 1` is a written plan, not code.**
  There is no 1→2 step; the notes describe how one would be added.
- **A different client's representation of the payload would split a traceId.**
  The digest is taken over the `transaction` string as the client put it on the
  wire; two clients encoding the same payment differently would hash differently.
  No such case was tested.

## Clean clone

Verified from a real `git clone` into a temporary directory (not a worktree),
with a frozen lockfile, on the same machine:

```
$ git clone <repo> /tmp/x402-clean2 && cd /tmp/x402-clean2     # at 5452811
$ pnpm install --frozen-lockfile
...
+ better-sqlite3 13.2.0        (prebuild present for linux-x64, darwin-arm64 and
                                 six more; loaded from prebuilds/, no compile)
Done in 1.2s using pnpm v10.13.1

$ node -e "const D=require('better-sqlite3'); ..."     # run from packages/store
better-sqlite3 ok { v: '3.54.1' }

$ pnpm verify
$ pnpm format:check     All matched files use Prettier code style!
$ pnpm lint             (no output)
$ pnpm typecheck        core · ui · probes · store · explorer · mcp · web · demo
                        · examples/broken · examples/pay → Done ×10
$ pnpm test
    packages/core       5 files ·  105 passed
    examples/pay        2 files ·   11 passed
    packages/ui         4 files ·   27 passed
    packages/probes     5 files (1 skipped) · 30 passed | 1 skipped (live, opt-in)
    packages/store      7 files ·   39 passed
    examples/broken     1 file  ·   16 passed
    apps/web            5 files ·   71 passed
    packages/explorer   6 files ·   47 passed
    packages/mcp        5 files ·   36 passed
$ pnpm secret-scan      secret-scan: clean (186 files)
EXIT=0
```

`better-sqlite3` 13.2.0 ships prebuilt binaries for eight platforms, and the
install extracted them rather than compiling: the tarball's `prebuilds/` directory
holds `darwin-arm64.node`, `darwin-x64.node`, `linux-arm64.node`,
`linux-x64.node`, `linuxmusl-arm64.node`, `linuxmusl-x64.node`,
`win32-arm64.node` and `win32-x64.node`. On this macOS machine a `build/Release`
directory is present as well (node-gyp ran during an earlier install); the CI
step `Native module is usable` asserts the binary loads so a missing prebuild
fails there rather than at the first tool call. It ran on CI for the first time
on 2026-12-22 and passed; the latest green run is
[run 51342154090](https://github.com/Zedit42/x402-lens/actions/runs/51342154090),
at `5452811`.

### Git history scan

The working tree is not the whole repository. Every blob in every commit was
scanned with the same CRC16-checked strkey rule the commit hook uses
(`scripts/secret-scan.mjs` exports the check from `packages/core/src/strkey.ts`):

```
history scan: objects=699 blobs_scanned=373 skipped_large_or_missing=0 findings=0
```

That line is the scan as of `5452811`, the commit just before the one that carries
this text: no Stellar secret seed, private key block, AWS key, GitHub token, Slack
token or `sk-…` key in any of the 373 blobs across every commit up to it. The
commit that adds this sentence was scanned too, by the tree scan in `pnpm verify`
and by the same history scan re-run before the push; the number above is not
rewritten by each document commit. The first scan, before the first push, counted
every object rather than only blobs (317 objects, same zero findings). `.env`, `*.sqlite`,
`*.sqlite-wal`, `*.sqlite-shm` and `node_modules` have never been committed —
the only path in the history matching those patterns is `.env.example`, which
carries names and no values.

## Commands

```bash
pnpm install
pnpm verify     # format, lint, typecheck, test, secret-scan

pnpm bench        # the local numbers in this README (no network)
pnpm bench --live # adds the testnet probe numbers

pnpm -C examples/broken test      # the four scenarios, from recorded fixtures
pnpm -C examples/broken capture   # re-record them (network; not in CI)
pnpm -C examples/broken demo      # diagnose them and file the traces

X402_LENS_LIVE=1 pnpm -C packages/probes test   # opt-in testnet probe tests

pnpm -C packages/explorer start   # browse them at http://127.0.0.1:4319/

pnpm -C apps/web build            # the public page: apps/web/dist
pnpm -C apps/web serve            # http://127.0.0.1:4399/
pnpm -C apps/web test:e2e         # Playwright, the built page, fixtures only
node scripts/verify-vercel-build.mjs   # what a fresh Vercel import would do
```

Environment variables are named in `.env.example` (names only, no values):
`X402_LENS_RPC_URL`, `X402_LENS_HORIZON_URL`, `X402_LENS_FACILITATOR_URL`,
`X402_LENS_NETWORK`, `X402_LENS_TIMEOUT_MS`, `X402_LENS_CACHE_TTL_MS`,
`X402_LENS_STORE_MAX_TRACES`, `X402_LENS_STORE_MAX_AGE_HOURS`,
`X402_LENS_EXPLORER_HOST`, `X402_LENS_EXPLORER_PORT`, and
`X402_LENS_EXAMPLE_SEED` — the last one is read **only** by
`examples/broken/src/seed.ts`, only from the environment, and only for a scenario
that has to actually sign; scenarios 1 and 2 fail before signing and need it
empty.

`pnpm verify` never touches the network: the scenario tests and the probe tests
read recorded fixtures, and the only network-capable commands (`capture`,
`bench --live`, `X402_LENS_LIVE=1`) are opt-in and off in CI.

## Recording the demo

The demo video is a build artefact, not a committed file. One command records
all seven segments and composites them:

```bash
pnpm install
pnpm -C demo record
```

It needs `vhs` (`brew install vhs`) for the five terminal segments, `ffmpeg` for
the composite, and Chromium for Playwright (`pnpm -C demo exec playwright
install chromium`), which records the explorer and renders the caption cards.

Output: `demo/out/x402-lens-demo.mp4`, **1920×1080, H.264, about 103 s, no audio**
— the video is captioned with short English sentences, not narrated. One still
from each segment is written to `demo/out/frames/`. The segments, the tape files
and the per-segment commands are in [`demo/README.md`](demo/README.md);
`demo/out/` is in `.gitignore`.

The segments, in order: the title card; the four broken scenarios; the arranged
ledger case (the longest, 30 s); the local explorer; the public web explorer,
where the arranged receipt against a real testnet x402-shaped settlement puts "This payment
settled. Do not retry." at the top of the page — under the strip that says the receipt
is arranged — with the transfer rows (XLM (native), 1.0000000 XLM) and the six-stage
pipeline below, followed by a receipt that names another transaction and the warning
that replaces comparison; **our own payment**, diagnosed from the saved Horizon record
with its stellar.expert link; and the MCP walkthrough. In the web segment Horizon is
answered from the recorded fixture, so the take is deterministic — the caption names
the page, not a live lookup.

The recording is checked for leaks: every frame in `demo/out/frames/` and 17 sampled
frames across the finished MP4 were read with OCR and the text searched for a home
directory, a user name, `localhost`, `.env`, `fromSecret`, a seed-shaped string and
token patterns — zero matches, and no loopback address either: the pay script is not
run during the recording, the segment reads the output that was saved from it, and the
data is byte-identical between takes.
