/**
 * `@x402-lens/core` public surface.
 *
 * The engine is a library first: it can be imported and called with no MCP
 * server, no store and no UI present.
 */

export { STAGES, OUTCOMES, CAUSES, TRACE_CORRELATIONS } from "./types.js";
export type {
  Stage,
  Outcome,
  Cause,
  TraceCorrelation,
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
  SettlementWindowInput,
  ProbeResults,
  Exchange,
} from "./types.js";
export { SPEND_CONTROLS_PREFIX, isSpendControlsRejection } from "./client-errors.js";
export { isConditionShaped, conditionShapeViolations } from "./condition.js";
export {
  PAYMENT_RESPONSE_HEADER,
  PAYMENT_RESPONSE_HEADER_NAMES,
  PAYMENT_RESPONSE_HEADER_V1,
  readPaymentResponseHeader,
} from "./headers.js";
export type {
  HeaderBag,
  PaymentResponseHeaderName,
  PaymentResponseHeaderReading,
  PaymentResponseReceipt,
} from "./headers.js";
export { compareStroops, isStroopString } from "./stroops.js";
export {
  containsStellarSecretSeed,
  crc16xmodem,
  encodeAccountStrkey,
  encodeContractStrkey,
  findSeedPaths,
  isContractStrkey,
  isStellarSecretSeed,
} from "./strkey.js";
export type { SeedFinding } from "./strkey.js";
export {
  CAUSE_TABLE,
  CODE_TO_CAUSE,
  LEDGER_SUCCESS_OVERRIDE_CONDITION,
  PROBE_DEPENDENT_CODES,
  SETTLED_CONDITION,
  SPEC_RETRYABLE_CAUSES,
  SUBMISSION_RETRYABLE_CAUSE,
  SUBMISSION_RETRYABLE_CODE,
  TABLE_RETRYABLE_CAUSES,
  renderCondition,
} from "./taxonomy.js";
export type { CauseRule, ConditionValues } from "./taxonomy.js";
export { resolveRetryable } from "./retryable.js";
export type { RetryableInput } from "./retryable.js";
export { effectiveSettlement, hashOf } from "./settlement.js";
export { diagnose } from "./diagnose.js";
export type { StoredAttempt, Trace, TraceStore } from "./store.js";
