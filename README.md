# x402-lens

A read-only diagnostic layer for x402 payments on Stellar. When a payment fails,
it tells you why, from the ledger, instead of forwarding the facilitator's error.

**Status: step 1 of the build order is done** — repository skeleton, CI, and the
`Diagnosis` contract with its tests. No network yet. See
[`docs/SDK_NOTES.md`](docs/SDK_NOTES.md) for the reconciliation with
`@x402/stellar` 2.34.0.

## Layout

```
packages/core/     diagnosis engine, types. No I/O, no server.
docs/SDK_NOTES.md  what the SDK actually does, with source quotes
```

## Where we differ from the spec

`BUILD_SPEC.md` §11 names a tool `x402_pay` that would attempt a payment through
the lens. §3 forbids signing, submitting, and holding a key — "not even on
testnet". The SDK has no path that builds a payment payload without a signer, so
the two sections cannot both hold.

§3 is the section the spec marks non-negotiable, so the lens never signs. The
MCP surface will expose `x402_submit`, taking a payload signed outside the lens.
This trade-off is recorded in `docs/SDK_NOTES.md` §6 and will be repeated in the
README's "not done" section before submission.

## Commands

```bash
pnpm install
pnpm verify     # format, lint, typecheck, test, secret-scan
```
