/**
 * Reading the settlement receipt the resource server echoes back.
 *
 * The header the facilitator's verdict travels in has two names: x402 v2 uses
 * `PAYMENT-RESPONSE`, v1 used `X-PAYMENT-RESPONSE` (BUILD_SPEC.md:173). Most
 * material online shows the v1 name, so a reader that only knows one of them
 * silently reports "no receipt" against a server that sent one.
 *
 * The lens reads both and writes neither: it is read-only, and the header is
 * emitted by the resource server, not by anything in this repository
 * (`@x402/core` 2.34.0 `dist/cjs/http/index.js:1270` builds it).
 *
 * Nothing here parses HTML or evaluates anything: the value is base64 JSON,
 * decoded with `globalThis.atob` where it exists (every target browser and Node
 * 18+) and with `Buffer` as a fallback, and then only known fields are read off
 * it. The decode is portable on purpose: the public web explorer calls this
 * function in a browser, where `Buffer` does not exist.
 */

/** The x402 v2 header name. */
export const PAYMENT_RESPONSE_HEADER = "PAYMENT-RESPONSE";

/** The x402 v1 header name, still accepted on read. */
export const PAYMENT_RESPONSE_HEADER_V1 = "X-PAYMENT-RESPONSE";

/** The header names accepted on read, newest first. */
export const PAYMENT_RESPONSE_HEADER_NAMES = [
  PAYMENT_RESPONSE_HEADER,
  PAYMENT_RESPONSE_HEADER_V1,
] as const;

/** One of the accepted header names. */
export type PaymentResponseHeaderName = (typeof PAYMENT_RESPONSE_HEADER_NAMES)[number];

/** The settled receipt, as far as it is read here. */
export interface PaymentResponseReceipt {
  /** Whether the settlement succeeded, per the receipt. */
  success: boolean | null;
  /** Transaction hash, empty string when nothing was broadcast. */
  transaction: string | null;
  /** CAIP-2 network the receipt names. */
  network: string | null;
  /** Payer the receipt names. */
  payer: string | null;
  /** Failure code, when the receipt carries one. */
  errorReason: string | null;
  /** Amount in stroops, integer string, when the receipt carries one. */
  amount: string | null;
}

/** What was found in the response headers. */
export interface PaymentResponseHeaderReading {
  /** Whether a receipt header arrived at all. */
  present: boolean;
  /** Which of the two names it arrived under, when one did. */
  name: PaymentResponseHeaderName | null;
  /** The decoded receipt, when the value could be decoded. */
  receipt: PaymentResponseReceipt | null;
  /** Why the value could not be decoded, when it could not. */
  problem: string | null;
}

/** A header bag, as `Headers` or a plain object both provide it. */
export type HeaderBag =
  Record<string, string | string[] | undefined> | { get(name: string): string | null };

/** Reads a header by name from either a plain object or a `Headers`-like. */
function lookup(headers: HeaderBag, name: string): string | null {
  if (typeof (headers as { get?: unknown }).get === "function") {
    const value = (headers as { get(name: string): string | null }).get(name);
    return typeof value === "string" ? value : null;
  }
  const bag = headers as Record<string, string | string[] | undefined>;
  const wanted = name.toLowerCase();
  for (const key of Object.keys(bag)) {
    if (key.toLowerCase() !== wanted) {
      continue;
    }
    const value = bag[key];
    if (typeof value === "string") {
      return value;
    }
    if (Array.isArray(value) && typeof value[0] === "string") {
      return value[0];
    }
  }
  return null;
}

/**
 * Decodes a base64 string to text without assuming Node.
 *
 * `globalThis.atob` is present in Node 18+ and in every target browser; `Buffer`
 * is the fallback for a Node build with a stubbed global. When neither exists
 * the error says so rather than failing later with a confusing one.
 */
function decodeBase64ToText(value: string): string {
  const atobFn = (globalThis as { atob?: (input: string) => string }).atob;
  if (typeof atobFn === "function") {
    const binary = atobFn(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }
  const bufferCtor = (globalThis as { Buffer?: typeof Buffer }).Buffer;
  if (bufferCtor !== undefined) {
    return bufferCtor.from(value, "base64").toString("utf8");
  }
  throw new Error("no base64 decoder available: neither atob nor Buffer is defined");
}

/** Reads a string field off the decoded receipt, or null. */
function field(source: Record<string, unknown>, key: string): string | null {
  const value = source[key];
  return typeof value === "string" ? value : null;
}

/**
 * Reads the settlement receipt from a set of response headers.
 *
 * @param headers - Response headers, plain object or `Headers`.
 * @returns Whether a receipt arrived, under which name, and what it said. A
 * header that is present but undecodable is still *present*: the difference
 * between "the server forgot the receipt" and "the receipt was unreadable" is
 * exactly what a diagnosis has to keep apart.
 */
export function readPaymentResponseHeader(headers: HeaderBag): PaymentResponseHeaderReading {
  for (const name of PAYMENT_RESPONSE_HEADER_NAMES) {
    const raw = lookup(headers, name);
    if (raw === null) {
      continue;
    }
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      return { present: true, name, receipt: null, problem: "the receipt header was empty" };
    }
    let decoded: unknown;
    try {
      decoded = JSON.parse(decodeBase64ToText(trimmed));
    } catch (error) {
      return {
        present: true,
        name,
        receipt: null,
        problem: `the receipt header was not base64 JSON: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    if (typeof decoded !== "object" || decoded === null || Array.isArray(decoded)) {
      return {
        present: true,
        name,
        receipt: null,
        problem: "the receipt header decoded to something that is not an object",
      };
    }
    const source = decoded as Record<string, unknown>;
    return {
      present: true,
      name,
      receipt: {
        success: typeof source["success"] === "boolean" ? source["success"] : null,
        transaction: field(source, "transaction"),
        network: field(source, "network"),
        payer: field(source, "payer"),
        errorReason: field(source, "errorReason"),
        amount: field(source, "amount"),
      },
      problem: null,
    };
  }
  return { present: false, name: null, receipt: null, problem: null };
}
