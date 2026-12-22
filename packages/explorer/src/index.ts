/**
 * `@x402-lens/explorer` public surface.
 *
 * A local, read-only web view over the trace store: the rendering functions, the
 * read-only store reader and the loopback-bound server. Nothing in this package
 * writes to the store, signs anything, or makes an outbound request of its own;
 * the only link it produces is a stellar.expert URL for a transaction hash that
 * is already in the record.
 */

export {
  escapeHtml,
  formatStroops,
  isHexHash,
  explorerNetworkPath,
  explorerTxUrl,
  clipEvidence,
} from "./format.js";
export { pipelineFor, stageStatuses } from "./pipeline.js";
export type { StageStatus, StageView } from "./pipeline.js";
export { renderList, renderTrace, renderNotFound } from "./html.js";
export { outcomeLabel, retryableLabel } from "@x402-lens/ui";
export { StoreReader, StoreReadError, READABLE_SCHEMA_VERSION } from "./store-reader.js";
export type { ListedTrace } from "./store-reader.js";
export { startExplorer, bindHost, LOOPBACK_HOST, FILTERABLE_OUTCOMES } from "./server.js";
export type { ExplorerServerOptions, RunningExplorer } from "./server.js";
