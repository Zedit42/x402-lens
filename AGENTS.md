# AGENTS.md: notes for an agent working in this repository

`x402-lens` reads the Stellar ledger and tells you why an x402 payment failed,
instead of repeating what the facilitator said. That distinction matters because
`@x402/stellar` 2.34.0 answers `settle_exact_stellar_transaction_failed` for a
transaction that is still pending **and** for one the ledger then recorded as
`SUCCESS`: an agent that believes "failed" pays twice.

This package is **read-only**. It never signs, never submits a payment, never
holds a key, and never tells you what to run. Its three MCP tools diagnose an
attempt that already happened.

## Setup

Not repeated here: see **How to run** in [`README.md`](README.md) for the Node and
pnpm versions, the install, the demo command and the environment variable names.

## MCP server

The server speaks MCP over stdio (`packages/mcp/src/stdio.ts`). Point an MCP
client at it with absolute paths:

```json
{
  "mcpServers": {
    "x402-lens": {
      "command": "pnpm",
      "args": ["-s", "-C", "/absolute/path/to/x402-lens/packages/mcp", "serve"],
      "env": {
        "X402_LENS_DB": "/absolute/path/to/x402-lens/records/examples-broken.sqlite"
      }
    }
  }
}
```

`X402_LENS_DB` is optional: without it the server files attempts in memory and
`x402_trace` only sees the current process. With it, attempts go to that SQLite
file and survive a restart. Nothing is written to stdout except protocol
messages.

## The three tools

Every tool returns its answer as **`structuredContent`**, validated against the
output schema the server declares: a `Diagnosis`, never a string to parse. The
same `Diagnosis` is also returned as one short text block beside it.

### `x402_diagnose`

Diagnose an exchange that already happened.

Input (all fields optional; supply what you captured):

| field                       | type                                                                                                                                                                                                                                                                                                   | meaning                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `requirements`              | `{ amount: string, assetCode?: string \| null, asset: string, payTo: string, network: string, payer: string \| null }`                                                                                                                                                                                 | the 402 requirements as published; `amount` is stroops as an integer string             |
| `http`                      | `{ paymentRequired: boolean, paymentResponseHeaderName: string \| null, paymentResponseHeaderPresent: boolean, status: number \| null }`                                                                                                                                                               | what the resource server answered                                                       |
| `clientException`           | `{ name: string, message: string, account: string \| null, asset: string \| null, cause: string \| null }`                                                                                                                                                                                             | the exception the client threw, verbatim                                                |
| `facilitator`               | `{ kind: "verify_response" \| "settle_response", success: boolean \| null, invalidReason: string \| null, errorReason: string \| null, errorMessage: string \| null, transaction: string \| null, payer: string \| null, network: string \| null, extra: object \| null, httpStatus: number \| null }` | the facilitator's reply                                                                 |
| `facilitatorTransportError` | `string \| null`                                                                                                                                                                                                                                                                                       | when the call never produced a reply                                                    |
| `stageReached`              | one of `challenge, sign, verify, settle, confirm, deliver`                                                                                                                                                                                                                                             | how far the attempt got; defaults to `settle`                                           |
| `capturedAt`                | `string`                                                                                                                                                                                                                                                                                               | ISO 8601; defaults to now                                                               |
| `traceId`                   | `string`                                                                                                                                                                                                                                                                                               | keep an existing id to join a trace                                                     |
| `resolution`                | `{ hash: string \| null, resolved: boolean, resolvedBy: "ledger" \| "facilitator" \| "absent", ledgerOutcome: "success" \| "failed" \| "not_found" \| "unknown" \| null }`                                                                                                                             | what you already learned about a broadcast hash                                         |
| `paymentPayload`            | `object \| null`                                                                                                                                                                                                                                                                                       | the signed payload, only so its transaction can be hashed; the envelope is never stored |

Output: `Diagnosis`.

### `x402_submit`

Forward a payload that was signed **outside** this server to a facilitator, then
diagnose the reply. One payload, one call, one diagnosis, and the lens never signs
and never retries.

| field                 | type                                                                            | meaning                                  |
| --------------------- | ------------------------------------------------------------------------------- | ---------------------------------------- |
| `facilitatorUrl`      | `string`                                                                        | base URL, without `/verify` or `/settle` |
| `network`             | `string`                                                                        | CAIP-2 id, e.g. `stellar:testnet`        |
| `endpoint`            | `"verify" \| "settle"`                                                          | defaults to `settle`                     |
| `paymentPayload`      | `object`                                                                        | the x402 payment payload, already signed |
| `paymentRequirements` | `object`                                                                        | the requirements from the 402 it answers |
| `requirements`        | same as `x402_diagnose.requirements`                                            | optional parsed view                     |
| `resource`            | `{ status: number \| null, contentType: string \| null, body: string \| null }` | what the resource returned               |
| `httpStatus`          | `number \| null`                                                                | the resource server's status             |

Output: `Diagnosis` plus `resource` at the same level.

### `x402_trace`

Every attempt filed under one `traceId`, oldest first.

Input: `{ traceId: string }`.
Output: `{ traceId: string, attempts: Array<{ sequence: number, recordedAt: string, diagnosis: Diagnosis }> }`.
An id nothing was filed under returns an empty attempt list, not an error.

### The `Diagnosis` shape

`traceId`, `stage`, `outcome` (`ok` | `failed` | `settlement_pending`), `cause`
(from the closed set, `null` when the outcome is `ok`), `retryable`,
`condition` (what must be true, a condition and not an instruction), `evidence`
(what was observed: `payerAccountExists`, `payerNativeBalance`,
`trustlineExists`, `trustlineLimit`, `assetBalance`, `requestedAsset`,
`requestedAmount`, `network`, `account`, `accountRole`, `payeeAccount`,
`payeeTrustlineExists`, `paymentResponseHeaderPresent`,
`paymentResponseHeaderName`, `facilitatorStatus`, `facilitatorReason`,
`facilitatorContradictedLedger`, `facilitatorExtra`, `simulationError`,
`clientExceptionName`, `clientExceptionMessage`, `paymentDigest`,
`traceCorrelation`, `probesRunAt`), `transaction`, `explorerUrl`, `durationMs`,
`settlement` (`hash`, `resolved`, `resolvedBy`, `ledgerOutcome`).

Amounts are integer strings of stroops everywhere. No field is a float.

## How to read `retryable`

`retryable` answers one question only: **may a new payment attempt be issued?**

- `retryable: true`: nothing observed says the money moved. No settlement hash
  is unresolved, and what failed is something a new attempt can change (an
  expired authorization entry, an unreachable facilitator).
- `retryable: false`: either the ledger shows a **successful** settlement, in
  which case a retry would pay twice, or the blocker is a fact about the
  accounts that a retry cannot change (no trustline, an empty balance, a wrong
  asset, a wrong network).

Two things it does not mean:

- **A facilitator's failure reply, on its own, does not make a settled payment
  retryable.** When the ledger shows `SUCCESS` and the facilitator answered
  `success: false`, `outcome` is `ok` and `retryable` is `false`
  (`evidence.facilitatorContradictedLedger` is `true`). Trust the ledger.
- **An unresolved broadcast hash is not retryable either.** While the ledger has
  not decided, `outcome` is `settlement_pending` and `retryable` is `false`: a
  second payment would sit next to one that may already have settled.

`retryable` is about a **new** attempt. Resubmitting the same signed payload is a
different operation with different risks and is not what this boolean describes.

## Where signing lives

Only `examples/pay` signs, and only on testnet, with a keypair generated in
memory. Nothing under `packages/` or `apps/` may sign or submit, and static
checks enforce that.

That package made one real payment on testnet through the public x402.org
facilitator:

- transaction `f50379e33c3a3d25230cf111caa2d3712c017de12f5a667a061760f8b9f99df7`
  (ledger 6401382, `successful: true`),
  <https://stellar.expert/explorer/testnet/tx/f50379e33c3a3d25230cf111caa2d3712c017de12f5a667a061760f8b9f99df7>
- payer `GBG37BBWP7LBNNHDD5NEDVV7QNRQCHEJOZFLZI2DMZN6O7NYV6C3TX4L`, payee
  `GCNMGODQUJAEU66AF2ZQZHPGNJVAUTGEQE3G3T5B2OLPLH5HPFZKE5PS`, 0.1000000 XLM
- the seed was generated in memory and never written down, so the key is gone

Ask any of the three tools about that hash and the answer is `outcome: "ok"`,
`cause: null`, `retryable: false`, `facilitatorContradictedLedger: false`. It is
also the fifth row of the public page's example list, labelled
"ours, a real x402 payment". See "Ours, a real x402 payment" in
[`README.md`](README.md).
