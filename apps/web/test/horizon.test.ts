/**
 * The Horizon lookup, mocked: which network answers, what a miss means, and
 * what an unanswered request means. Neither is ever reported as a failure.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import { HORIZON_TIMEOUT_MS, lookupTransaction } from "../src/horizon.js";
import { jsonResponse, mockFetch } from "./helpers/mock-fetch.js";

const HASH = "8eaa21fb1f8dd0cebeb05bccfdc17ab2a6afdee3093804f54f6771f372530d8c";
const RECORD = {
  hash: HASH,
  successful: true,
  ledger: 6384091,
  created_at: "2026-12-22T12:55:12Z",
  envelope_xdr: "AAAA",
  result_xdr: "AAAA",
  source_account: "GC4AHT7OJ4IX2GXOTPIHBWIQLQ4JFIEPZ4ZCIG3DZRO7PX2VJMXUVNSA",
  fee_account: "GC4AHT7OJ4IX2GXOTPIHBWIQLQ4JFIEPZ4ZCIG3DZRO7PX2VJMXUVNSA",
  fee_charged: "7209",
  max_fee: "12140",
  operation_count: 1,
};

afterEach(() => {
  vi.useRealTimers();
});

describe("lookupTransaction", () => {
  it("asks testnet first and reports which network answered", async () => {
    const mock = mockFetch((url) =>
      url.startsWith("https://horizon-testnet.stellar.org/") ? jsonResponse(RECORD) : undefined,
    );
    const result = await lookupTransaction(HASH, mock.fetch);
    expect(result.kind).toBe("found");
    if (result.kind === "found") {
      expect(result.network).toBe("testnet");
      expect(result.transaction.ledger).toBe(6384091);
      expect(result.transaction.successful).toBe(true);
    }
    expect(mock.calls.map((c) => c.url)).toEqual([
      `https://horizon-testnet.stellar.org/transactions/${HASH}`,
    ]);
  });

  it("falls back to mainnet when testnet says 404", async () => {
    const mock = mockFetch((url) => {
      if (url.startsWith("https://horizon-testnet.stellar.org/")) {
        return jsonResponse({ status: 404 }, 404);
      }
      if (url.startsWith("https://horizon.stellar.org/")) {
        return jsonResponse({ ...RECORD, ledger: 50000000 });
      }
      return undefined;
    });
    const result = await lookupTransaction(HASH, mock.fetch);
    expect(result.kind).toBe("found");
    if (result.kind === "found") {
      expect(result.network).toBe("mainnet");
      expect(result.transaction.ledger).toBe(50000000);
    }
    expect(mock.calls).toHaveLength(2);
  });

  it("says not found when neither network knows the hash", async () => {
    const mock = mockFetch(() => jsonResponse({ status: 404 }, 404));
    const result = await lookupTransaction(HASH, mock.fetch);
    expect(result).toEqual({ kind: "not_found" });
    expect(mock.calls).toHaveLength(2);
  });

  it("says indeterminate, not failed, when Horizon answers 500", async () => {
    const mock = mockFetch(() => jsonResponse({ status: 500 }, 500));
    const result = await lookupTransaction(HASH, mock.fetch);
    expect(result.kind).toBe("indeterminate");
    if (result.kind === "indeterminate") {
      expect(result.reason).toContain("500");
    }
  });

  it("aborts a hanging request at the deadline and says indeterminate", async () => {
    vi.useFakeTimers();
    // A fetch that never resolves but does honour the abort signal.
    const requests: string[] = [];
    const hanging = (url: string, init: { signal: AbortSignal }): Promise<Response> =>
      new Promise<Response>((_resolve, reject) => {
        requests.push(url);
        init.signal.addEventListener("abort", () => {
          reject(new Error("aborted"));
        });
      });
    const promise = lookupTransaction(HASH, hanging);
    // Each network gets its own 3s deadline: testnet first, then mainnet, so
    // two deadlines pass before the lookup gives up.
    await vi.advanceTimersByTimeAsync(HORIZON_TIMEOUT_MS + 10);
    await vi.advanceTimersByTimeAsync(HORIZON_TIMEOUT_MS + 10);
    const result = await promise;
    expect(result.kind).toBe("indeterminate");
    if (result.kind === "indeterminate") {
      expect(result.reason).toContain("3s");
    }
    // Both networks were asked, each aborted at its own deadline.
    expect(requests).toHaveLength(2);
  });

  it("treats a body that is not a transaction record as indeterminate", async () => {
    const mock = mockFetch(() => jsonResponse({ hello: "world" }));
    const result = await lookupTransaction(HASH, mock.fetch);
    expect(result.kind).toBe("indeterminate");
  });
});
