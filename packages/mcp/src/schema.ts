/**
 * The MCP contract: input and output schemas, bound to core's types.
 *
 * The output schema is not a hand-copied description of `Diagnosis`; it is
 * checked against the TypeScript type at compile time by the `Equals` assertion
 * at the bottom of this file. If core's shape changes and this file does not,
 * `pnpm typecheck` fails, so the two cannot drift.
 *
 * Amounts stay integer strings here as everywhere else: no schema in this file
 * has a numeric amount, and none of the code converts one.
 */

import { z } from "zod";

import { CAUSES, OUTCOMES, STAGES, TRACE_CORRELATIONS } from "@x402-lens/core";
import type {
  AccountRole,
  Cause,
  Diagnosis,
  Outcome,
  Stage,
  TraceCorrelation,
} from "@x402-lens/core";

/**
 * The enums are built straight from core's frozen tuples rather than from a
 * re-typed copy, so a member added in core appears here without an edit.
 */
export const stageSchema = z.enum(STAGES).describe("Lifecycle stage the payment reached.");
export const outcomeSchema = z
  .enum(OUTCOMES)
  .describe(
    "ok, failed, or settlement_pending when a hash was broadcast but the ledger has not decided.",
  );
export const causeSchema = z.enum(CAUSES).describe("Why it failed, from the spec's closed set.");
const ACCOUNT_ROLES = ["payer", "payee"] as const;
export const accountRoleSchema = z
  .enum(ACCOUNT_ROLES)
  .describe("Which account the finding concerns.");
export const traceCorrelationSchema = z
  .enum(TRACE_CORRELATIONS)
  .describe("How strongly the traceId identifies one payment.");

/** Asset identity as the 402 published it. */
export const requestedAssetSchema = z.object({
  code: z.string(),
  issuer: z.string().describe("SEP-41 contract address, C..."),
});

/** What we observed, never what the facilitator claimed. */
export const evidenceSchema = z.object({
  payerAccountExists: z.boolean().nullable(),
  payerNativeBalance: z.string().nullable().describe("Stroops, integer string. Never a float."),
  trustlineExists: z.boolean().nullable(),
  trustlineLimit: z.string().nullable(),
  assetBalance: z.string().nullable().describe("Stroops, integer string. Never a float."),
  requestedAsset: requestedAssetSchema.nullable(),
  requestedAmount: z.string().nullable().describe("Stroops, integer string. Never a float."),
  network: z.string().nullable(),
  account: z.string().nullable(),
  accountRole: accountRoleSchema.nullable(),
  payeeAccount: z.string().nullable(),
  payeeTrustlineExists: z.boolean().nullable(),
  paymentResponseHeaderPresent: z.boolean(),
  paymentResponseHeaderName: z.string().nullable(),
  facilitatorStatus: z.number().nullable(),
  facilitatorReason: z.string().nullable().describe("Verbatim facilitator string, for comparison."),
  facilitatorContradictedLedger: z.boolean(),
  facilitatorExtra: z.record(z.string(), z.unknown()).nullable(),
  simulationError: z.string().nullable(),
  clientExceptionName: z.string().nullable(),
  clientExceptionMessage: z.string().nullable(),
  paymentDigest: z
    .string()
    .nullable()
    .describe("SHA-256 of the signed payload, hex. The payload itself is never kept."),
  traceCorrelation: z
    .enum(TRACE_CORRELATIONS)
    .describe(
      "payment when the traceId was derived from the payload digest, parameters when only the five parameter fields were available.",
    ),
  probesRunAt: z.string().describe("ISO 8601."),
});

/** How a broadcast hash was reconciled. */
export const settlementResolutionSchema = z.object({
  hash: z.string().nullable(),
  resolved: z.boolean(),
  resolvedBy: z.enum(["ledger", "facilitator", "absent"]),
  ledgerOutcome: z.enum(["success", "failed", "not_found", "unknown"]).nullable(),
});

/** The product. This is what every tool returns as structured content. */
export const diagnosisSchema = z.object({
  traceId: z.string(),
  stage: stageSchema,
  outcome: outcomeSchema,
  cause: causeSchema.nullable().describe("Null when outcome is ok: there is no failure reason."),
  retryable: z
    .boolean()
    .describe("Whether a NEW payment could succeed without double-payment risk."),
  condition: z.string().describe("What must be true for this payment to succeed. A condition."),
  evidence: evidenceSchema,
  transaction: z.string().nullable(),
  explorerUrl: z.string().nullable(),
  durationMs: z.number(),
  settlement: settlementResolutionSchema,
});

/** The resource a successful payment unlocked, when the caller observed one. */
export const resourceSchema = z.object({
  status: z.number().nullable().describe("HTTP status the resource server answered with."),
  contentType: z.string().nullable(),
  body: z.string().nullable().describe("Response body as text, truncated by the caller."),
});

/**
 * x402_submit returns the Diagnosis with the resource beside it, at the same
 * level, so an agent can branch on `cause` without unwrapping anything.
 */
export const submitOutputSchema = diagnosisSchema.extend({
  resource: resourceSchema.nullable(),
});

/** One stored attempt: the diagnosis plus the order it arrived in. */
export const storedAttemptSchema = z.object({
  sequence: z.number().describe("Monotonic sequence number, so order never depends on a clock."),
  recordedAt: z.string().describe("ISO 8601 time the attempt was filed."),
  diagnosis: diagnosisSchema,
});

/** x402_trace returns every attempt that shares one traceId, oldest first. */
export const traceOutputSchema = z.object({
  traceId: z.string(),
  attempts: z.array(storedAttemptSchema).describe("Attempts, ordered oldest first."),
});

/** Input: a captured exchange, as JSON, to diagnose after the fact. */
export const diagnoseInputSchema = z.object({
  requirements: z
    .object({
      amount: z.string().describe("Stroops, integer string."),
      assetCode: z.string().nullable().optional(),
      asset: z.string().describe("SEP-41 contract address."),
      payTo: z.string(),
      network: z.string(),
      payer: z.string().nullable(),
    })
    .nullable()
    .optional(),
  http: z
    .object({
      paymentRequired: z.boolean(),
      paymentResponseHeaderName: z.string().nullable(),
      paymentResponseHeaderPresent: z.boolean(),
      status: z.number().nullable(),
    })
    .nullable()
    .optional(),
  clientException: z
    .object({
      name: z.string(),
      message: z.string(),
      account: z.string().nullable(),
      asset: z.string().nullable(),
      cause: z.string().nullable(),
    })
    .nullable()
    .optional(),
  facilitator: z
    .object({
      kind: z.enum(["verify_response", "settle_response"]),
      success: z.boolean().nullable(),
      invalidReason: z.string().nullable(),
      errorReason: z.string().nullable(),
      errorMessage: z.string().nullable(),
      transaction: z.string().nullable(),
      payer: z.string().nullable(),
      network: z.string().nullable(),
      extra: z.record(z.string(), z.unknown()).nullable(),
      httpStatus: z.number().nullable(),
    })
    .nullable()
    .optional(),
  facilitatorTransportError: z.string().nullable().optional(),
  stageReached: stageSchema.optional(),
  capturedAt: z.string().optional(),
  traceId: z.string().optional(),
  resolution: settlementResolutionSchema.nullable().optional(),
  paymentPayload: z
    .record(z.string(), z.unknown())
    .nullable()
    .optional()
    .describe(
      "The signed payload this attempt carried, when the caller has it. Only payload.transaction is read, and only to hash it: the envelope is never stored, and with it the traceId separates two payments that share parameters.",
    ),
});

/** Input: forward a payload that was signed outside the lens, then diagnose. */
export const submitInputSchema = z.object({
  facilitatorUrl: z.string().describe("Base URL of the facilitator, without /verify or /settle."),
  network: z.string().describe("CAIP-2 network id, e.g. stellar:testnet."),
  endpoint: z.enum(["verify", "settle"]).default("settle"),
  paymentPayload: z
    .record(z.string(), z.unknown())
    .describe("The x402 payment payload, already signed outside this process."),
  paymentRequirements: z
    .record(z.string(), z.unknown())
    .describe("The requirements from the 402 that the payload answers."),
  requirements: z
    .object({
      amount: z.string().describe("Stroops, integer string."),
      assetCode: z.string().nullable().optional(),
      asset: z.string(),
      payTo: z.string(),
      network: z.string(),
      payer: z.string().nullable(),
    })
    .nullable()
    .optional()
    .describe("Parsed view of the requirements, so the diagnosis carries its fields."),
  resource: resourceSchema.nullable().optional(),
  httpStatus: z.number().nullable().optional(),
});

/** Input: fetch every attempt stored under one traceId. */
export const traceInputSchema = z.object({
  traceId: z.string().describe("The traceId a previous tool result reported."),
});

/** True when two types are identical, used to bind a schema to a type. */
type Equals<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/**
 * Compile-time proof that the output schema is core's Diagnosis, field for
 * field: a mismatch in either direction fails `tsc` here.
 */
const _diagnosisMatchesCore: Equals<z.infer<typeof diagnosisSchema>, Diagnosis> = true;
/** Same proof for the literal fields, so a renamed member fails the build. */
const _stageMatchesCore: Equals<z.infer<typeof stageSchema>, Stage> = true;
const _outcomeMatchesCore: Equals<z.infer<typeof outcomeSchema>, Outcome> = true;
const _causeMatchesCore: Equals<z.infer<typeof causeSchema>, Cause> = true;
const _roleMatchesCore: Equals<z.infer<typeof accountRoleSchema>, AccountRole> = true;
const _correlationMatchesCore: Equals<
  z.infer<typeof traceCorrelationSchema>,
  TraceCorrelation
> = true;

void _diagnosisMatchesCore;
void _stageMatchesCore;
void _outcomeMatchesCore;
void _causeMatchesCore;
void _roleMatchesCore;
void _correlationMatchesCore;
