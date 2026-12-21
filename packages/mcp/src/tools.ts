/**
 * The three tools: x402_submit, x402_diagnose, x402_trace.
 *
 * Two properties of this module are structural rather than stylistic:
 *
 *  - **No signing.** Nothing here imports a signer, reads a key or calls
 *    `sign`. `x402_submit` forwards a payload that was signed outside the lens
 *    and diagnoses the reply (docs/SDK_NOTES.md §6).
 *  - **No seed leaves the boundary.** Every input is scanned for a Stellar
 *    secret seed before anything else happens; a seed is refused with a message
 *    that names the field and never the value (BUILD_SPEC.md §13).
 *
 * Every result carries the `Diagnosis` as structured content. There is no path
 * that stringifies a diagnosis into an error message: an agent branches on
 * `cause` and `retryable` without parsing prose (BUILD_SPEC.md §11).
 */

import { randomUUID } from "node:crypto";

import { diagnose, findSeedPaths } from "@x402-lens/core";
import type { Diagnosis, Exchange, FacilitatorReplyInput } from "@x402-lens/core";

import { forwardToFacilitator, versionOf } from "./facilitator.js";
import type { FacilitatorEndpoint } from "./facilitator.js";
import type { Trace, TraceStore } from "./trace.js";
import { deriveTraceId, paymentDigestOf } from "./trace.js";

/** The refusal a tool returns when an input carries a Stellar secret seed. */
export interface SeedRefusal {
  /** Always true: the call was refused before any work was done. */
  refused: true;
  /** Why it was refused, one sentence. */
  reason: "stellar_secret_seed";
  /** Dotted paths of the offending fields. Never the values. */
  fields: string[];
}

/**
 * Scans tool input for a Stellar secret seed.
 *
 * @returns A refusal naming the offending fields, or null when the input is
 * clean. The seed itself is never copied into the refusal.
 */
export function refuseSeed(input: unknown): SeedRefusal | null {
  const findings = findSeedPaths(input);
  if (findings.length === 0) {
    return null;
  }
  return {
    refused: true,
    reason: "stellar_secret_seed",
    fields: findings.map((finding) => finding.path),
  };
}

/** What a tool needs from the outside world. */
export interface ToolContext {
  /** Where attempts are filed. In-memory until a store package exists. */
  store: TraceStore;
  /** Injected for tests; defaults to the platform fetch. */
  fetchImpl?: typeof fetch;
  /** Injected for tests; defaults to `randomUUID`. */
  newTraceId?: () => string;
  /** Injectable clock, so timestamps are deterministic in tests. */
  now?: () => string;
}

/** A tool's successful return: the diagnosis, plus any extra fields. */
export type ToolResult<T> = { structuredContent: T } | SeedRefusal;

/** Narrowing helper: whether a tool result is a seed refusal. */
export function isSeedRefusal<T>(result: ToolResult<T>): result is SeedRefusal {
  return (result as SeedRefusal).refused === true;
}

/** Input to x402_diagnose, already validated by the schema. */
export interface DiagnoseInput {
  requirements?: {
    amount: string;
    assetCode?: string | null | undefined;
    asset: string;
    payTo: string;
    network: string;
    payer: string | null;
  } | null;
  http?: {
    paymentRequired: boolean;
    paymentResponseHeaderName: string | null;
    paymentResponseHeaderPresent: boolean;
    status: number | null;
  } | null;
  clientException?: {
    name: string;
    message: string;
    account: string | null;
    asset: string | null;
    cause: string | null;
  } | null;
  facilitator?: FacilitatorReplyInput | null;
  facilitatorTransportError?: string | null;
  stageReached?: Exchange["stageReached"];
  capturedAt?: string;
  traceId?: string;
  resolution?: Exchange["resolution"];
  /**
   * The signed payload this attempt carried, when the caller has it.
   *
   * Only `payload.transaction` is read, and only to hash it: the envelope is
   * never stored, and its digest is what lets the traceId tell two payments
   * with identical parameters apart (docs/SDK_NOTES.md 21).
   */
  paymentPayload?: Record<string, unknown> | null;
}

/**
 * The digest of a payload's signed transaction, or null.
 *
 * `@x402/stellar` 2.34.0 nests the envelope at `payload.transaction`
 * (`dist/cjs/exact/client/index.js:328`); any other shape yields null and the
 * traceId falls back to its parameter-only form, visibly.
 */
function digestOfPayload(payload: Record<string, unknown> | null | undefined): string | null {
  if (payload === null || payload === undefined) {
    return null;
  }
  const inner = payload["payload"];
  const transaction =
    typeof inner === "object" && inner !== null
      ? (inner as Record<string, unknown>)["transaction"]
      : undefined;
  return paymentDigestOf(transaction);
}

/**
 * The traceId for a captured exchange.
 *
 * Derived from the payment's own fields when the requirements are known, so a
 * second diagnosis of the same payment lands in the same trace. A caller that
 * supplies its own `traceId` keeps it, which is how an out-of-band attempt
 * joins an existing trace.
 */
function traceIdFor(input: DiagnoseInput): string {
  if (typeof input.traceId === "string" && input.traceId !== "") {
    return input.traceId;
  }
  const requirements = input.requirements ?? null;
  if (requirements === null) {
    return `x402:${randomUUID().replaceAll("-", "").slice(0, 32)}`;
  }
  return deriveTraceId({
    network: requirements.network,
    payer: requirements.payer,
    payee: requirements.payTo,
    asset: requirements.asset,
    amount: requirements.amount,
    paymentDigest: digestOfPayload(input.paymentPayload),
  });
}

/**
 * Diagnoses an exchange that already happened.
 *
 * @param input - A captured exchange, as the caller observed it.
 * @param context - Storage and injectable dependencies.
 */
export async function diagnoseExchange(
  input: DiagnoseInput,
  context: ToolContext,
): Promise<ToolResult<Diagnosis>> {
  const refusal = refuseSeed(input);
  if (refusal !== null) {
    return refusal;
  }
  const now = context.now ?? (() => new Date().toISOString());
  const exchange: Exchange = {
    traceId: traceIdFor(input),
    stageReached: input.stageReached ?? "settle",
    requirements: input.requirements
      ? {
          amount: input.requirements.amount,
          assetCode: input.requirements.assetCode ?? null,
          asset: input.requirements.asset,
          payTo: input.requirements.payTo,
          network: input.requirements.network,
          payer: input.requirements.payer,
        }
      : null,
    http: input.http
      ? {
          paymentRequired: input.http.paymentRequired,
          paymentResponseHeaderName: input.http.paymentResponseHeaderName,
          paymentResponseHeaderPresent: input.http.paymentResponseHeaderPresent,
          status: input.http.status,
        }
      : null,
    clientException: input.clientException
      ? {
          kind: "client_exception",
          name: input.clientException.name,
          message: input.clientException.message,
          account: input.clientException.account,
          asset: input.clientException.asset,
          cause: input.clientException.cause,
        }
      : null,
    facilitator: input.facilitator ?? null,
    probes: null,
    facilitatorTransportError: input.facilitatorTransportError ?? null,
    settlementWindow: null,
    capturedAt: input.capturedAt ?? now(),
    probeResults: null,
    resolution: input.resolution ?? null,
    paymentDigest: digestOfPayload(input.paymentPayload),
  };
  const diagnosis = await diagnose(exchange);
  context.store.append(diagnosis, now());
  return { structuredContent: diagnosis };
}

/** Input to x402_submit, already validated by the schema. */
export interface SubmitInput {
  facilitatorUrl: string;
  network: string;
  endpoint?: FacilitatorEndpoint;
  paymentPayload: Record<string, unknown>;
  paymentRequirements: Record<string, unknown>;
  requirements?: DiagnoseInput["requirements"];
  resource?: {
    status: number | null;
    contentType: string | null;
    body: string | null;
  } | null;
  httpStatus?: number | null;
}

/**
 * What x402_submit returns: the diagnosis with the resource beside it, flat.
 *
 * Flat rather than nested so an agent reads `cause` and `retryable` at the top
 * level of the result, the same place they sit in every other tool.
 */
export type SubmitOutput = Diagnosis & { resource: SubmitInput["resource"] | null };

/**
 * Forwards an already-signed payload to a facilitator and diagnoses the reply.
 *
 * The lens does not sign and does not retry: one payload, one call, one
 * diagnosis. A settlement that comes back with a hash and no verdict is
 * reported as `settlement_pending` with `retryable: false`, which is the whole
 * point of the tool.
 */
export async function submitPayment(
  input: SubmitInput,
  context: ToolContext,
): Promise<ToolResult<SubmitOutput>> {
  const refusal = refuseSeed(input);
  if (refusal !== null) {
    return refusal;
  }
  const now = context.now ?? (() => new Date().toISOString());
  const endpoint = input.endpoint ?? "settle";
  const forwarded = await forwardToFacilitator({
    facilitatorUrl: input.facilitatorUrl,
    endpoint,
    x402Version: versionOf(input.paymentPayload),
    paymentPayload: input.paymentPayload,
    paymentRequirements: input.paymentRequirements,
    ...(context.fetchImpl === undefined ? {} : { fetchImpl: context.fetchImpl }),
  });

  const requirements = input.requirements ?? null;
  const paymentDigest = digestOfPayload(input.paymentPayload);
  const traceId =
    requirements === null
      ? `x402:${(context.newTraceId ?? randomUUID)().replaceAll("-", "").slice(0, 32)}`
      : deriveTraceId({
          network: requirements.network,
          payer: requirements.payer,
          payee: requirements.payTo,
          asset: requirements.asset,
          amount: requirements.amount,
          paymentDigest,
        });

  const exchange: Exchange = {
    traceId,
    stageReached: endpoint === "verify" ? "verify" : "settle",
    requirements: requirements
      ? {
          amount: requirements.amount,
          assetCode: requirements.assetCode ?? null,
          asset: requirements.asset,
          payTo: requirements.payTo,
          network: requirements.network,
          payer: requirements.payer,
        }
      : null,
    http: {
      paymentRequired: true,
      paymentResponseHeaderPresent: false,
      paymentResponseHeaderName: null,
      status: input.httpStatus ?? null,
    },
    clientException: null,
    facilitator: forwarded.ok ? forwarded.reply : null,
    probes: null,
    facilitatorTransportError: forwarded.ok ? null : forwarded.transportError,
    settlementWindow: null,
    capturedAt: now(),
    probeResults: null,
    resolution: null,
    paymentDigest,
  };

  const diagnosis = await diagnose(exchange);
  context.store.append(diagnosis, now());
  return { structuredContent: { ...diagnosis, resource: input.resource ?? null } };
}

/** Input to x402_trace. */
export interface TraceInput {
  traceId: string;
}

/**
 * Every attempt filed under one traceId, oldest first.
 *
 * @returns The trace when anything was stored under that id, else an empty
 * attempt list for the same id. Never throws for an unknown id.
 */
export function readTrace(input: TraceInput, context: ToolContext): Trace {
  const stored = context.store.get(input.traceId);
  if (stored === null) {
    return { traceId: input.traceId, attempts: [] };
  }
  return stored;
}
