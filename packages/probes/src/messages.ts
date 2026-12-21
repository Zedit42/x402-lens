/**
 * Diagnostic-event strings the official client turns into typed errors.
 *
 * Provenance: `@x402/stellar` 2.34.0, `dist/cjs/index.js` lines 166 and 167.
 * They are copied here rather than imported, so `packages/probes` compares the
 * ledger's own words against exactly what the client would compare them
 * against, without depending on the client's module layout.
 *
 * `@x402/stellar` looks for these with `args[0].includes(message)` over the
 * diagnostic events of a `simulateTransaction` reply
 * (`dist/cjs/index.js:169-186`), and maps them to `TrustlineMissingError` and
 * `InsufficientBalanceError` (`:205-213`).
 */
export const TRUSTLINE_MISSING_MESSAGE = "trustline entry is missing for account";

/** See TRUSTLINE_MISSING_MESSAGE. */
export const INSUFFICIENT_BALANCE_MESSAGE = "resulting balance is not within the allowed range";
