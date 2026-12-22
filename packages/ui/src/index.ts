/**
 * `@x402-lens/ui` public surface.
 *
 * The rendering primitives both UIs share: escaping, stroop formatting, the
 * stellar.expert link rule, the six-stage pipeline and the outcome wording.
 * Strings only — no DOM, no framework, no I/O, no network.
 */

export {
  clipEvidence,
  escapeHtml,
  explorerNetworkPath,
  explorerTxUrl,
  formatStroops,
  isHexHash,
} from "./format.js";
export {
  LEDGER_OBSERVABLE_STAGES,
  ledgerPipelineFor,
  pipelineFor,
  stageStatusLabel,
  stageStatuses,
} from "./pipeline.js";
export type { StageStatus, StageView } from "./pipeline.js";
export { outcomeKind, outcomeLabel, retryableLabel } from "./labels.js";
export { STYLES, badge, conditionBlock, correlationWarning, pageShell } from "./shell.js";
