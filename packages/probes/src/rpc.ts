/**
 * A JSON-RPC client that can actually be cancelled.
 *
 * Timeouts here are real cancellations: an `AbortController` is aborted after
 * `timeoutMs` and the underlying fetch is torn down, rather than a promise race
 * that leaves the socket open and the work running.
 *
 * No signing, no submission: the only methods this module ever sends are
 * `getLedgerEntries`, `simulateTransaction` and `getTransaction`, all reads.
 */

import { ProbeIndeterminateError } from "./errors.js";

/** The read-only RPC methods this package is allowed to call. */
export type ReadOnlyRpcMethod = "getLedgerEntries" | "simulateTransaction" | "getTransaction";

/** Everything the transport needs beyond the request itself. */
export interface RpcOptions {
  /** Endpoint URL, e.g. `https://soroban-testnet.stellar.org`. */
  url: string;
  /** Injected for tests; defaults to the platform fetch. */
  fetchImpl?: typeof fetch;
  /** Hard deadline for one call, in milliseconds. Default 3000. */
  timeoutMs?: number;
}

/** The failure modes a caller must treat as indeterminate. */
export interface RpcFailure {
  kind: "timeout" | "transport" | "http" | "jsonrpc";
  reason: string;
}

/**
 * Reads the `result` of a JSON-RPC call, or explains why there is none.
 *
 * @returns The `result` object on success, or an {@link RpcFailure}.
 */
export async function postReadOnly(
  method: ReadOnlyRpcMethod,
  params: unknown,
  options: RpcOptions,
): Promise<{ ok: true; result: unknown } | { ok: false; failure: RpcFailure }> {
  const timeoutMs = options.timeoutMs ?? 3000;
  const doFetch = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    const response = await doFetch(options.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        ok: false,
        failure: { kind: "http", reason: `HTTP ${response.status} from ${method}` },
      };
    }

    const body: unknown = await response.json();
    if (typeof body !== "object" || body === null) {
      return { ok: false, failure: { kind: "jsonrpc", reason: `${method} answered a non-object` } };
    }
    const envelope = body as { error?: { message?: string }; result?: unknown };
    if (envelope.error !== undefined) {
      return {
        ok: false,
        failure: { kind: "jsonrpc", reason: `${method}: ${envelope.error.message ?? "RPC error"}` },
      };
    }
    return { ok: true, result: envelope.result };
  } catch (error) {
    const aborted = controller.signal.aborted;
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      failure: aborted
        ? { kind: "timeout", reason: `${method} timed out after ${timeoutMs} ms` }
        : { kind: "transport", reason: `${method}: ${message}` },
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Throws the indeterminate error a failed read deserves. */
export function fail(failure: RpcFailure): never {
  throw new ProbeIndeterminateError(failure.reason);
}
