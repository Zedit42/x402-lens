/**
 * `@x402-lens/probes` public surface.
 *
 * Read-only ledger probes for the diagnosis engine: account existence,
 * trustline presence and balance, from Soroban RPC. Nothing here signs, submits
 * or holds a key; the only RPC methods ever sent are reads.
 */

export { ProbeIndeterminateError } from "./errors.js";
export { INSUFFICIENT_BALANCE_MESSAGE, TRUSTLINE_MISSING_MESSAGE } from "./messages.js";
export { postReadOnly } from "./rpc.js";
export type { ReadOnlyRpcMethod, RpcFailure, RpcOptions } from "./rpc.js";
export { LedgerReader } from "./reader.js";
export type { ReaderOptions } from "./reader.js";
export { runProbes } from "./probes.js";
export type { ProbeInput, ProbeRun } from "./probes.js";
