/**
 * The shared rendering primitives, re-exported for the explorer's own callers.
 *
 * The implementations live in `@x402-lens/ui` so that the local explorer and
 * the public web explorer render the same formatting, the same stellar.expert
 * link rule and the same six-stage pipeline from one source rather than two
 * copies that can drift.
 */

export {
  clipEvidence,
  escapeHtml,
  explorerNetworkPath,
  explorerTxUrl,
  formatStroops,
  isHexHash,
} from "@x402-lens/ui";
