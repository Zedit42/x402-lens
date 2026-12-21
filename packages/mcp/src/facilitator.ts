/**
 * Forwarding an already-signed payload to a facilitator, and reading its reply.
 *
 * This module is the only place the lens talks to a facilitator, and it is a
 * forwarder: the payload arrives signed, is stored in no variable beyond the
 * request body, and is sent as-is. Nothing here inspects, produces or alters a
 * signature, and there is no key material anywhere in this package.
 *
 * The request and reply shapes are `@x402/core` 2.34.0's, copied as constants so
 * this package does not import the x402 runtime (docs/SDK_NOTES.md §18):
 *
 *  - request body: `{ x402Version, paymentPayload, paymentRequirements }`
 *    (`dist/cjs/http/index.js:582-586`)
 *  - verify reply: `{ isValid, invalidReason?, invalidMessage?, payer?, extra? }`
 *    (`dist/cjs/http/index.js:389-396`)
 *  - settle reply: `{ success, errorReason?, errorMessage?, payer?, transaction,
 *    network, amount?, extra? }` (`dist/cjs/http/index.js:397-407`)
 */

import type { FacilitatorReplyInput } from "@x402-lens/core";

/** The two facilitator endpoints a forwarder may call. */
export const FACILITATOR_ENDPOINTS = ["verify", "settle"] as const;

/** Which facilitator endpoint to call. */
export type FacilitatorEndpoint = (typeof FACILITATOR_ENDPOINTS)[number];

/** What was asked of the facilitator. */
export interface ForwardInput {
  /** Base URL, without `/verify` or `/settle`. */
  facilitatorUrl: string;
  /** Which endpoint to call. */
  endpoint: FacilitatorEndpoint;
  /** The x402 version the payload declares. */
  x402Version: number;
  /** The payload, already signed outside this process. */
  paymentPayload: Record<string, unknown>;
  /** The requirements the payload answers. */
  paymentRequirements: Record<string, unknown>;
  /** Hard deadline for the facilitator call, in milliseconds. */
  timeoutMs?: number;
  /** Injected for tests; defaults to the platform fetch. */
  fetchImpl?: typeof fetch;
}

/** Either a reply as it arrived, or why there was none. */
export type ForwardResult =
  | { ok: true; reply: FacilitatorReplyInput; httpStatus: number; raw: unknown }
  | { ok: false; transportError: string; httpStatus: number | null };

/** The default deadline for a facilitator call. */
const DEFAULT_TIMEOUT_MS = 30_000;

/** Reads a string field, or null when it is absent or not a string. */
function str(source: Record<string, unknown>, key: string): string | null {
  const value = source[key];
  return typeof value === "string" ? value : null;
}

/** Reads a record field, or null when it is absent or not a record. */
function record(source: Record<string, unknown>, key: string): Record<string, unknown> | null {
  const value = source[key];
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/**
 * Turns a parsed facilitator body into a reply input.
 *
 * The two reply kinds carry different reason field names — `invalidReason` on a
 * verify reply, `errorReason` on a settle reply — and both are read here so
 * that the diagnosis engine receives the string under the name the reply used.
 *
 * @param endpoint - Which endpoint answered, which fixes the reply's shape.
 * @param body - The parsed response body.
 * @param httpStatus - The HTTP status that carried it.
 * @returns The reply input, with the raw reason preserved verbatim.
 */
export function replyFromBody(
  endpoint: FacilitatorEndpoint,
  body: unknown,
  httpStatus: number,
): FacilitatorReplyInput {
  const source =
    typeof body === "object" && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  if (endpoint === "verify") {
    const valid = source["isValid"];
    return {
      kind: "verify_response",
      success: typeof valid === "boolean" ? valid : null,
      invalidReason: str(source, "invalidReason"),
      errorReason: null,
      errorMessage: str(source, "invalidMessage"),
      transaction: null,
      payer: str(source, "payer"),
      network: str(source, "network"),
      extra: record(source, "extra"),
      httpStatus,
    };
  }
  const success = source["success"];
  return {
    kind: "settle_response",
    success: typeof success === "boolean" ? success : null,
    invalidReason: null,
    errorReason: str(source, "errorReason"),
    errorMessage: str(source, "errorMessage"),
    transaction: str(source, "transaction"),
    payer: str(source, "payer"),
    network: str(source, "network"),
    extra: record(source, "extra"),
    httpStatus,
  };
}

/**
 * Sends an already-signed payload to one facilitator endpoint.
 *
 * @returns The reply when the facilitator answered with a body it could be read
 * from, else the transport error. A reply whose body cannot be parsed is a
 * transport error, not an empty reply: an unreadable answer is not evidence.
 */
export async function forwardToFacilitator(input: ForwardInput): Promise<ForwardResult> {
  const url = `${input.facilitatorUrl.replace(/\/+$/u, "")}/${input.endpoint}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, input.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const fetchImpl = input.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        x402Version: input.x402Version,
        paymentPayload: input.paymentPayload,
        paymentRequirements: input.paymentRequirements,
      }),
      signal: controller.signal,
    });
    const text = await response.text();
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return {
        ok: false,
        transportError: `facilitator answered ${String(response.status)} with a body that is not JSON`,
        httpStatus: response.status,
      };
    }
    return {
      ok: true,
      reply: replyFromBody(input.endpoint, body, response.status),
      httpStatus: response.status,
      raw: body,
    };
  } catch (error) {
    return {
      ok: false,
      transportError: error instanceof Error ? error.message : String(error),
      httpStatus: null,
    };
  } finally {
    clearTimeout(timeout);
  }
}

/** The x402 version a payload declares, defaulting to 2. */
export function versionOf(payload: Record<string, unknown>): number {
  const declared = payload["x402Version"];
  return typeof declared === "number" ? declared : 2;
}
