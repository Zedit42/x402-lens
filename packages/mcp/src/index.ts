/**
 * `@x402-lens/mcp` public surface.
 *
 * The MCP server and its three tools. No signing, no key material, no new
 * payments: `x402_submit` forwards a payload signed elsewhere.
 */

export { buildServer } from "./server.js";
export type { ServerOptions } from "./server.js";
export { diagnoseExchange, readTrace, refuseSeed, submitPayment, isSeedRefusal } from "./tools.js";
export type {
  DiagnoseInput,
  SeedRefusal,
  SubmitInput,
  SubmitOutput,
  ToolContext,
  ToolResult,
  TraceInput,
} from "./tools.js";
export { deriveTraceId, paymentDigestOf } from "./trace.js";
export { InMemoryTraceStore } from "./trace.js";
export type { StoredAttempt, Trace, TraceIdentity, TraceStore } from "./trace.js";
export { forwardToFacilitator, replyFromBody, versionOf } from "./facilitator.js";
export type { FacilitatorEndpoint, ForwardInput, ForwardResult } from "./facilitator.js";
export {
  accountRoleSchema,
  causeSchema,
  diagnoseInputSchema,
  diagnosisSchema,
  evidenceSchema,
  outcomeSchema,
  resourceSchema,
  settlementResolutionSchema,
  stageSchema,
  storedAttemptSchema,
  submitInputSchema,
  submitOutputSchema,
  traceCorrelationSchema,
  traceInputSchema,
  traceOutputSchema,
} from "./schema.js";
