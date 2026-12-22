import { describe, expect, it } from "vitest";

import { outcomeLabel, retryableLabel } from "../src/index.js";
import { renderList, renderTrace } from "../src/html.js";
import { makeDiagnosis, SAMPLE_HASH } from "./helpers/diagnosis.js";

/** One attempt, as the store hands it back. */
function attempt(sequence: number, overrides: Parameters<typeof makeDiagnosis>[0] = {}) {
  return {
    sequence,
    recordedAt: `2026-12-22T10:00:0${String(sequence)}.000Z`,
    diagnosis: makeDiagnosis(overrides),
  };
}

describe("outcome labels", () => {
  it("distinguishes the three outcomes in words, not only in colour", () => {
    const pending = outcomeLabel("settlement_pending");
    const failed = outcomeLabel("failed");
    const ok = outcomeLabel("ok");
    expect(pending).not.toBe(failed);
    expect(pending).toContain("settlement_pending");
    expect(pending).toContain("not settled yet");
    expect(failed).not.toContain("settlement_pending");
    expect(ok).toContain("settled");
    expect(new Set([pending, failed, ok]).size).toBe(3);
  });

  it("writes retryable as a word on both sides", () => {
    expect(retryableLabel(true)).toBe("retryable: yes");
    expect(retryableLabel(false)).toBe("retryable: no");
  });
});

describe("renderList", () => {
  it("lists traces newest first with an outcome badge and a retryable word", () => {
    const traces = [
      { traceId: "x402:newest", attempts: [attempt(2)], latest: attempt(2) },
      {
        traceId: "x402:older",
        attempts: [attempt(1, { outcome: "settlement_pending", cause: "settlement_pending" })],
        latest: attempt(1, { outcome: "settlement_pending", cause: "settlement_pending" }),
      },
    ];
    const html = renderList(traces, null);
    expect(html.indexOf("x402:newest")).toBeLessThan(html.indexOf("x402:older"));
    expect(html).toContain("settlement_pending — not settled yet");
    expect(html).toContain("retryable: no");
  });

  it("says an empty store is empty rather than rendering a broken table", () => {
    expect(renderList([], null)).toContain("No traces stored yet.");
  });

  it("escapes a hostile string from the store", () => {
    const html = renderList(
      [
        {
          traceId: "x402:<script>alert(1)</script>",
          attempts: [attempt(1)],
          latest: attempt(1),
        },
      ],
      null,
    );
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("shows the attempt count when a payment has more than one attempt", () => {
    const both = attempt(1);
    const html = renderList(
      [{ traceId: "x402:multi", attempts: [attempt(1), attempt(2)], latest: attempt(2) }],
      null,
    );
    expect(html).toContain("2 attempts");
    expect(both.sequence).toBe(1);
  });
});

describe("renderTrace", () => {
  it("renders pending and failed differently, and keeps retryable visible", () => {
    const pending = renderTrace("x402:p", [
      attempt(1, {
        outcome: "settlement_pending",
        cause: "settlement_pending",
        retryable: false,
        stage: "confirm",
        transaction: SAMPLE_HASH,
        settlement: {
          hash: SAMPLE_HASH,
          resolved: false,
          resolvedBy: "absent",
          ledgerOutcome: null,
        },
      }),
    ]);
    const failed = renderTrace("x402:f", [attempt(1, { outcome: "failed", retryable: false })]);
    expect(pending).toContain("settlement_pending — not settled yet");
    expect(pending).toContain("retryable: no");
    expect(pending).toContain("Attempt 1");
    expect(pending).not.toContain('class="badge failed"');
    expect(failed).toContain('class="badge failed"');
  });

  it("renders the six-stage pipeline with the failing stage marked", () => {
    const html = renderTrace("x402:p", [attempt(1, { stage: "verify", outcome: "failed" })]);
    for (const stage of ["challenge", "sign", "verify", "settle", "confirm", "deliver"]) {
      expect(html).toContain(`. ${stage} — `);
    }
    expect(html).toContain("Failing stage: <strong>verify</strong>");
  });

  it("says a pending payment stopped, not failed, and says nothing for a settled one", () => {
    const pending = renderTrace("x402:p", [
      attempt(1, {
        outcome: "settlement_pending",
        cause: "settlement_pending",
        stage: "confirm",
        transaction: SAMPLE_HASH,
      }),
    ]);
    expect(pending).toContain("Stopped at stage: <strong>confirm</strong> (pending)");
    expect(pending).not.toContain("Failing stage");

    const settled = renderTrace("x402:ok", [
      attempt(1, { stage: "confirm", outcome: "ok", cause: null, retryable: false }),
    ]);
    // A payment that went through did not fail anywhere: the detail view must
    // not accuse a stage of failing just because the payment reached it.
    expect(settled).not.toContain("Failing stage");
    expect(settled).not.toContain("Stopped at stage");
  });

  it("warns visibly when the trace was correlated by parameters alone", () => {
    const weak = makeDiagnosis({
      evidence: { ...makeDiagnosis().evidence, traceCorrelation: "parameters" },
    });
    const strong = makeDiagnosis({
      evidence: { ...makeDiagnosis().evidence, traceCorrelation: "payment" },
    });
    const weakHtml = renderTrace("x402:w", [{ sequence: 1, recordedAt: "t", diagnosis: weak }]);
    const strongHtml = renderTrace("x402:s", [{ sequence: 1, recordedAt: "t", diagnosis: strong }]);
    expect(weakHtml).toContain("Weak correlation.");
    expect(weakHtml).toContain("appear here as one payment with multiple attempts");
    expect(strongHtml).not.toContain("Weak correlation.");
  });

  it("shows the condition verbatim and adds no instruction of its own", () => {
    const diagnosis = makeDiagnosis({
      condition: "The balance of the payer account in the requested asset is below 500000 stroops.",
    });
    const html = renderTrace("x402:c", [{ sequence: 1, recordedAt: "t", diagnosis }]);
    expect(html).toContain(diagnosis.condition);
    // No remediation verbs: the explorer reports, it does not advise.
    for (const word of ["Run ", "run changeTrust", "you should", "Fix by", "Execute"]) {
      expect(html).not.toContain(word);
    }
  });

  it("shows no stellar.expert link when there is no transaction hash", () => {
    const html = renderTrace("x402:n", [attempt(1, { transaction: null })]);
    expect(html).not.toContain("https://stellar.expert");
    expect(html).toContain("No transaction hash was broadcast");
  });

  it("shows the right stellar.expert link when a hash is present", () => {
    const html = renderTrace("x402:h", [
      attempt(1, { transaction: SAMPLE_HASH, stage: "confirm" }),
    ]);
    expect(html).toContain(`https://stellar.expert/explorer/testnet/tx/${SAMPLE_HASH}`);
  });

  it("shows every attempt of one payment under one heading, in order", () => {
    const html = renderTrace("x402:two", [
      attempt(1, { outcome: "failed", cause: "facilitator_unreachable", retryable: true }),
      attempt(2, { outcome: "settlement_pending", cause: "settlement_pending", retryable: false }),
    ]);
    expect(html).toContain("2 settlement attempts");
    expect(html.indexOf("Attempt 1")).toBeLessThan(html.indexOf("Attempt 2"));
    expect(html).toContain("Attempt 2 (newest)");
  });

  it("shows the raw diagnosis fields the agent branches on", () => {
    const html = renderTrace("x402:e", [attempt(1)]);
    expect(html).toContain("no_trustline");
    expect(html).toContain("facilitatorReason");
    expect(html).toContain("invalid_exact_stellar_payload_simulation_failed");
    expect(html).toContain("accountRole");
  });
});
