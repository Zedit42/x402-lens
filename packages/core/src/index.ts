/**
 * `@x402-lens/core` public surface.
 *
 * The engine is a library first: it can be imported and called with no MCP
 * server, no store and no UI present.
 */

export { STAGES, OUTCOMES, CAUSES } from "./types.js";
export type {
  Stage,
  Outcome,
  Cause,
  AccountRole,
  RequestedAsset,
  Evidence,
  SettlementResolution,
  Diagnosis,
  LedgerProbes,
  AccountSnapshot,
  TransactionSnapshot,
  ClientExceptionInput,
  FacilitatorReplyInput,
  HttpExchangeInput,
  RequirementsInput,
  Exchange,
} from "./types.js";
export { isConditionShaped, conditionShapeViolations } from "./condition.js";
