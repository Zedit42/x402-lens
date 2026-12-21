/**
 * A JSON-RPC transport stand-in that dispatches on the method name.
 *
 * Every test in this package answers RPC calls from the recorded fixtures and
 * never reaches the network, so the suite behaves the same on a laptop with the
 * network off and on CI.
 *
 * Two properties are deliberate, because a mock that answers everything with
 * one canned reply hides mistakes instead of catching them:
 *
 *  - **Dispatch is by method.** `getLedgerEntries` and `simulateTransaction`
 *    have separate handlers and return separate fixtures. A reader that asked
 *    the wrong endpoint would get a wrong-shaped reply and fail.
 *  - **An unexpected method throws.** A call nobody registered is recorded in
 *    `unexpected` and rejected, rather than answered with an empty result that
 *    would look like a real, boring success.
 *
 * Every call is also counted per method, so a test can assert not only what was
 * read but how many times — the happy path's "zero calls" and the cache's
 * "zero extra calls" are assertions about these counters.
 */

import { fixtureResult } from "../fixtures/index.js";

/** The accepted asset contract's account used as "some account". */
export const TARGET = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";

/** The asset balance the low-balance fixture returned, in stroops. */
export const ORDINARY_BALANCE = "100000";

/** The RPC methods the reader is allowed to send. */
export type MockMethod = "getLedgerEntries" | "simulateTransaction" | "getTransaction";

/** What a handler is given: the JSON-RPC body, and the caller's abort signal. */
export interface MockCall {
  /** The parsed JSON-RPC request body, so a handler can answer per account. */
  body: { method?: unknown; params?: unknown };
  /** The abort signal from the caller's AbortController, when one was passed. */
  signal: AbortSignal | undefined;
}

/** Answers one JSON-RPC method. */
export type MockHandler = (call: MockCall) => Response | Promise<Response>;

/** Wraps a JSON-RPC `result` the way an HTTP response would carry it. */
export function reply(result: unknown): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

/** A transport plus the record of what was asked of it. */
export interface MockTransport {
  /** Hand this to `LedgerReader` as `fetchImpl`. */
  readonly fetch: typeof fetch;
  /** Call count per JSON-RPC method. Absent key means never called. */
  readonly counts: Record<string, number>;
  /** Methods in the order they were called, including unexpected ones. */
  readonly calls: string[];
  /** Methods nobody registered a handler for. Must stay empty in a passing test. */
  readonly unexpected: string[];
  /** Total number of RPC calls, of all methods. */
  totalCalls(): number;
}

/**
 * Builds a transport from per-method handlers.
 *
 * @param handlers - One handler per JSON-RPC method the test expects to be sent.
 * @returns The transport, with its call counters.
 */
export function mockTransport(
  handlers: Partial<Record<MockMethod, MockHandler>> = {},
): MockTransport {
  const counts: Record<string, number> = {};
  const calls: string[] = [];
  const unexpected: string[] = [];
  const registry: Record<string, MockHandler | undefined> = handlers;

  const fetchImpl = (async (_url: unknown, init?: unknown): Promise<Response> => {
    const request = init as { body?: unknown; signal?: AbortSignal } | undefined;
    const raw = typeof request?.body === "string" ? request.body : "{}";
    const parsed = JSON.parse(raw) as { method?: unknown; params?: unknown };
    const method = typeof parsed.method === "string" ? parsed.method : "";

    calls.push(method);
    counts[method] = (counts[method] ?? 0) + 1;

    const handler = registry[method];
    if (handler === undefined) {
      unexpected.push(method);
      throw new Error(`mock transport: unexpected JSON-RPC method ${JSON.stringify(method)}`);
    }
    return await handler({ body: parsed, signal: request?.signal });
  }) as unknown as typeof fetch;

  return {
    fetch: fetchImpl,
    counts,
    calls,
    unexpected,
    totalCalls: () => calls.length,
  };
}

/**
 * The transport every non-special test wants: account present, balance small.
 *
 * @param overrides - Handlers that replace the default for one method.
 */
export function fixtureTransport(
  overrides: Partial<Record<MockMethod, MockHandler>> = {},
): MockTransport {
  return mockTransport({
    getLedgerEntries: () => reply(fixtureResult("rpc_account_present")),
    simulateTransaction: () => reply(fixtureResult("rpc_low_balance")),
    ...overrides,
  });
}
