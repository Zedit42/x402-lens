/**
 * Swapping the trace store.
 *
 * The tools take a `TraceStore` and know nothing about backends. This test
 * drives the same two-submit sequence through the SQLite store to show the
 * interface is really the seam: nothing in the MCP layer changed to make it
 * work, only the object passed in.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { SqliteTraceStore } from "@x402-lens/store";

import { readTrace, submitPayment } from "../src/index.js";
import {
  PAYMENT_PAYLOAD,
  PAYMENT_REQUIREMENTS,
  PARSED_REQUIREMENTS,
  jsonReply,
  mockFacilitator,
  pendingReply,
} from "./helpers/mock-facilitator.js";

describe("the store is a seam, not an assumption", () => {
  it("files attempts in a SQLite store and reads them back through x402_trace", async () => {
    const dir = mkdtempSync(join(tmpdir(), "x402-lens-mcp-store-"));
    const store = new SqliteTraceStore({ path: join(dir, "traces.sqlite") });
    try {
      let call = 0;
      const transport = mockFacilitator({
        settle: () => {
          call += 1;
          return call === 1
            ? jsonReply({
                success: false,
                errorReason: "settle_exact_stellar_transaction_submission_retryable",
                transaction: "",
                extra: { retryable: true },
              })
            : pendingReply();
        },
      });
      const ctx = {
        store,
        fetchImpl: transport.fetch,
        now: () => "2026-12-22T10:00:00.000Z",
      };
      const input = {
        facilitatorUrl: "https://facilitator.invalid",
        network: "stellar:testnet",
        endpoint: "settle" as const,
        paymentPayload: PAYMENT_PAYLOAD,
        paymentRequirements: PAYMENT_REQUIREMENTS,
        requirements: PARSED_REQUIREMENTS,
      };
      const first = await submitPayment(input, ctx);
      const second = await submitPayment(input, ctx);
      if (!("structuredContent" in first) || !("structuredContent" in second)) {
        throw new Error("expected two diagnoses");
      }
      const trace = readTrace({ traceId: first.structuredContent.traceId }, ctx);
      expect(trace.attempts).toHaveLength(2);
      expect(trace.attempts.map((attempt) => attempt.diagnosis.outcome)).toEqual([
        "failed",
        "settlement_pending",
      ]);
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
