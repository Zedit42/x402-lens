import { describe, expect, it } from "vitest";
import type { Diagnosis } from "@x402-lens/core";

import {
  InMemoryTraceStore,
  deriveTraceId,
  diagnoseExchange,
  paymentDigestOf,
  readTrace,
  submitPayment,
} from "../src/index.js";
import { diagnosisSchema, submitOutputSchema, traceOutputSchema } from "../src/schema.js";
import {
  PAYMENT_PAYLOAD,
  PAYMENT_REQUIREMENTS,
  PARSED_REQUIREMENTS,
  jsonReply,
  mockFacilitator,
  pendingReply,
  settledReply,
} from "./helpers/mock-facilitator.js";

const NOW = "2026-12-22T10:00:00.000Z";

function context(transport = mockFacilitator()) {
  return {
    store: new InMemoryTraceStore(),
    fetchImpl: transport.fetch,
    now: () => NOW,
    transport,
  };
}

function submitInput(overrides: Record<string, unknown> = {}) {
  return {
    facilitatorUrl: "https://facilitator.invalid",
    network: "stellar:testnet",
    endpoint: "settle" as const,
    paymentPayload: PAYMENT_PAYLOAD,
    paymentRequirements: PAYMENT_REQUIREMENTS,
    requirements: PARSED_REQUIREMENTS,
    ...overrides,
  };
}

describe("x402_submit — the successful path", () => {
  it("a settled reply is outcome=ok with a null cause and one call", async () => {
    const transport = mockFacilitator({ settle: () => settledReply() });
    const ctx = context(transport);
    const result = await submitPayment(submitInput(), ctx);
    expect("structuredContent" in result).toBe(true);
    if (!("structuredContent" in result)) return;
    const diagnosis = result.structuredContent;
    expect(diagnosis.outcome).toBe("ok");
    expect(diagnosis.cause).toBeNull();
    expect(diagnosis.retryable).toBe(false);
    // One call, to the settle endpoint, and nothing else.
    expect(transport.counts).toEqual({ settle: 1 });
    expect(transport.unexpected).toEqual([]);
    // The result validates against the declared output schema.
    expect(submitOutputSchema.safeParse(result.structuredContent).success).toBe(true);
  });

  it("sends the payload through unchanged and does not retry", async () => {
    const transport = mockFacilitator({ settle: () => settledReply() });
    await submitPayment(submitInput(), context(transport));
    expect(transport.calls[0]?.body.paymentPayload).toEqual(PAYMENT_PAYLOAD);
    expect(transport.calls[0]?.body.paymentRequirements).toEqual(PAYMENT_REQUIREMENTS);
    expect(transport.totalCalls()).toBe(1);
  });

  it("does not call the verify endpoint when asked to settle", async () => {
    const transport = mockFacilitator({
      settle: () => settledReply(),
      verify: () => jsonReply({ isValid: true }),
    });
    await submitPayment(submitInput(), context(transport));
    expect(transport.counts).toEqual({ settle: 1 });
  });
});

describe("x402_submit — the failed paths", () => {
  it("a refused verify reply is failed with the mapped cause", async () => {
    const transport = mockFacilitator({
      verify: () =>
        jsonReply({ isValid: false, invalidReason: "invalid_exact_stellar_payload_wrong_asset" }),
    });
    const result = await submitPayment(submitInput({ endpoint: "verify" }), context(transport));
    if (!("structuredContent" in result)) throw new Error("expected a diagnosis");
    const diagnosis = result.structuredContent;
    expect(diagnosis.outcome).toBe("failed");
    expect(diagnosis.cause).toBe("asset_mismatch");
    expect(diagnosis.retryable).toBe(false);
    expect(diagnosis.evidence.facilitatorReason).toBe("invalid_exact_stellar_payload_wrong_asset");
  });

  it("an unrecognised code is unknown and the raw string is kept", async () => {
    const transport = mockFacilitator({
      settle: () =>
        jsonReply({
          success: false,
          errorReason: "brand_new_reason_from_a_future_facilitator",
          transaction: "",
          network: "stellar:testnet",
        }),
    });
    const result = await submitPayment(submitInput(), context(transport));
    if (!("structuredContent" in result)) throw new Error("expected a diagnosis");
    const diagnosis = result.structuredContent;
    expect(diagnosis.cause).toBe("unknown");
    expect(diagnosis.retryable).toBe(false);
    expect(diagnosis.evidence.facilitatorReason).toBe("brand_new_reason_from_a_future_facilitator");
  });

  it("a transport failure is facilitator_unreachable and retryable", async () => {
    const transport = mockFacilitator({
      settle: () => {
        throw new Error("connect ECONNREFUSED");
      },
    });
    const result = await submitPayment(submitInput(), context(transport));
    if (!("structuredContent" in result)) throw new Error("expected a diagnosis");
    const diagnosis = result.structuredContent;
    expect(diagnosis.cause).toBe("facilitator_unreachable");
    expect(diagnosis.retryable).toBe(true);
  });
});

describe("x402_submit — the settlement_pending path", () => {
  it("a hash with no verdict is settlement_pending and never retryable", async () => {
    const transport = mockFacilitator({ settle: () => pendingReply() });
    const result = await submitPayment(submitInput(), context(transport));
    if (!("structuredContent" in result)) throw new Error("expected a diagnosis");
    const diagnosis = result.structuredContent;
    expect(diagnosis.outcome).toBe("settlement_pending");
    expect(diagnosis.cause).toBe("settlement_pending");
    expect(diagnosis.retryable).toBe(false);
    expect(diagnosis.transaction).toBe("c".repeat(64));
    expect(diagnosis.explorerUrl).toContain("stellar.expert/explorer/testnet/tx/");
    expect(diagnosis.condition).toMatch(/ledger/iu);
  });

  it("a submission-retryable code with a hash still cannot be retryable", async () => {
    const transport = mockFacilitator({
      settle: () =>
        jsonReply({
          success: false,
          errorReason: "settle_exact_stellar_transaction_submission_retryable",
          transaction: "d".repeat(64),
          extra: { retryable: true, rpcStatus: "TRY_AGAIN_LATER" },
        }),
    });
    const result = await submitPayment(submitInput(), context(transport));
    if (!("structuredContent" in result)) throw new Error("expected a diagnosis");
    expect(result.structuredContent.outcome).toBe("settlement_pending");
    expect(result.structuredContent.retryable).toBe(false);
  });
});

describe("x402_diagnose — a captured exchange", () => {
  it("diagnoses a client exception without any facilitator call", async () => {
    const transport = mockFacilitator();
    const ctx = context(transport);
    const result = await diagnoseExchange(
      {
        requirements: PARSED_REQUIREMENTS,
        clientException: {
          name: "InsufficientBalanceError",
          message: "resulting balance is not within the allowed range",
          account: PARSED_REQUIREMENTS.payer,
          asset: PARSED_REQUIREMENTS.asset,
          cause: null,
        },
      },
      ctx,
    );
    if (!("structuredContent" in result)) throw new Error("expected a diagnosis");
    expect(result.structuredContent.cause).toBe("insufficient_balance");
    expect(result.structuredContent.stage).toBe("sign");
    expect(transport.totalCalls()).toBe(0);
  });

  it("the result is a Diagnosis object, not a stringified one", async () => {
    const result = await diagnoseExchange(
      {
        requirements: PARSED_REQUIREMENTS,
        facilitator: {
          kind: "settle_response",
          success: false,
          invalidReason: null,
          errorReason: "settle_exact_stellar_transaction_failed",
          errorMessage: null,
          transaction: "e".repeat(64),
          payer: PARSED_REQUIREMENTS.payer,
          network: "stellar:testnet",
          extra: null,
          httpStatus: 200,
        },
      },
      context(),
    );
    if (!("structuredContent" in result)) throw new Error("expected a diagnosis");
    const diagnosis: Diagnosis = result.structuredContent;
    expect(typeof diagnosis).toBe("object");
    expect(typeof diagnosis.cause).toBe("string");
    expect(typeof diagnosis.retryable).toBe("boolean");
    expect(typeof diagnosis.condition).toBe("string");
    expect(typeof diagnosis.evidence).toBe("object");
    expect(diagnosisSchema.safeParse(diagnosis).success).toBe(true);
  });

  it("files the diagnosis under the derived traceId", async () => {
    const ctx = context();
    await diagnoseExchange({ requirements: PARSED_REQUIREMENTS }, ctx);
    const expected = deriveTraceId({
      network: PARSED_REQUIREMENTS.network,
      payer: PARSED_REQUIREMENTS.payer,
      payee: PARSED_REQUIREMENTS.payTo,
      asset: PARSED_REQUIREMENTS.asset,
      amount: PARSED_REQUIREMENTS.amount,
    });
    expect(ctx.store.ids()).toEqual([expected]);
  });

  it("reports traceCorrelation=parameters when no payload was supplied", async () => {
    const ctx = context();
    const result = await diagnoseExchange({ requirements: PARSED_REQUIREMENTS }, ctx);
    if (!("structuredContent" in result)) throw new Error("expected a diagnosis");
    expect(result.structuredContent.evidence.traceCorrelation).toBe("parameters");
    expect(result.structuredContent.evidence.paymentDigest).toBeNull();
  });

  it("reports traceCorrelation=payment and files under the digest-derived id", async () => {
    const ctx = context();
    const otherPayload = { ...PAYMENT_PAYLOAD, payload: { transaction: "BBBB==" } };
    const first = await diagnoseExchange(
      { requirements: PARSED_REQUIREMENTS, paymentPayload: PAYMENT_PAYLOAD },
      ctx,
    );
    const second = await diagnoseExchange(
      { requirements: PARSED_REQUIREMENTS, paymentPayload: otherPayload },
      ctx,
    );
    if (!("structuredContent" in first) || !("structuredContent" in second)) {
      throw new Error("expected two diagnoses");
    }
    expect(first.structuredContent.evidence.traceCorrelation).toBe("payment");
    expect(first.structuredContent.evidence.paymentDigest).toBe(
      paymentDigestOf(PAYMENT_PAYLOAD.payload.transaction),
    );
    // Same parameters, different payload: two payments, two traces.
    expect(first.structuredContent.traceId).not.toBe(second.structuredContent.traceId);
    // The raw envelope is not carried anywhere in the diagnosis.
    expect(JSON.stringify(first.structuredContent)).not.toContain("AAAA==");
  });

  it("keeps a caller-supplied traceId", async () => {
    const ctx = context();
    const result = await diagnoseExchange(
      { requirements: PARSED_REQUIREMENTS, traceId: "x402:mine" },
      ctx,
    );
    if (!("structuredContent" in result)) throw new Error("expected a diagnosis");
    expect(result.structuredContent.traceId).toBe("x402:mine");
  });
});

describe("x402_trace — attempts grouped by traceId", () => {
  it("groups a submit retry and an unresolved hash under one traceId, in order", async () => {
    let call = 0;
    const transport = mockFacilitator({
      settle: () => {
        call += 1;
        return call === 1
          ? jsonReply({
              success: false,
              errorReason: "settle_exact_stellar_transaction_submission_retryable",
              transaction: "",
              extra: { retryable: true, rpcStatus: "TRY_AGAIN_LATER" },
            })
          : pendingReply();
      },
    });
    const ctx = context(transport);

    const first = await submitPayment(submitInput(), ctx);
    const second = await submitPayment(submitInput(), ctx);
    if (!("structuredContent" in first) || !("structuredContent" in second)) {
      throw new Error("expected two diagnoses");
    }
    // Two separate attempts, one logical payment: one traceId.
    expect(first.structuredContent.traceId).toBe(second.structuredContent.traceId);
    expect(first.structuredContent.outcome).toBe("failed");
    expect(first.structuredContent.retryable).toBe(true);
    expect(second.structuredContent.outcome).toBe("settlement_pending");
    expect(second.structuredContent.retryable).toBe(false);

    const trace = readTrace({ traceId: first.structuredContent.traceId }, ctx);
    expect(trace.attempts).toHaveLength(2);
    expect(trace.attempts.map((attempt) => attempt.sequence)).toEqual([1, 2]);
    expect(trace.attempts.map((attempt) => attempt.diagnosis.outcome)).toEqual([
      "failed",
      "settlement_pending",
    ]);
    // The invariant still holds inside the retry group.
    expect(
      trace.attempts.every(
        (attempt) =>
          attempt.diagnosis.outcome !== "settlement_pending" || !attempt.diagnosis.retryable,
      ),
    ).toBe(true);
    expect(traceOutputSchema.safeParse(trace).success).toBe(true);
  });

  it("an unknown traceId is an empty attempt list, not an error", () => {
    const trace = readTrace({ traceId: "x402:nope" }, context());
    expect(trace).toEqual({ traceId: "x402:nope", attempts: [] });
  });

  it("two different payments get different traceIds", () => {
    const one = deriveTraceId({
      network: "stellar:testnet",
      payer: "G1",
      payee: "G2",
      asset: "C1",
      amount: "100000",
    });
    const two = deriveTraceId({
      network: "stellar:testnet",
      payer: "G1",
      payee: "G2",
      asset: "C1",
      amount: "100001",
    });
    expect(one).not.toBe(two);
  });

  it("separates two payments that share parameters, once the payload digest is known", () => {
    const base = {
      network: "stellar:testnet",
      payer: "G1",
      payee: "G2",
      asset: "C1",
      amount: "100000",
    };
    const first = deriveTraceId({ ...base, paymentDigest: "a".repeat(64) });
    const second = deriveTraceId({ ...base, paymentDigest: "b".repeat(64) });
    expect(first).not.toBe(second);
    // The same payload digests to the same id: that is the retry case.
    expect(deriveTraceId({ ...base, paymentDigest: "a".repeat(64) })).toBe(first);
  });

  it("without a payload the id falls back to the five parameters, and says so", () => {
    const base = {
      network: "stellar:testnet",
      payer: "G1",
      payee: "G2",
      asset: "C1",
      amount: "100000",
    };
    // The documented limit: two distinct payments with identical parameters and
    // no payload cannot be told apart. Reported through traceCorrelation, never
    // silently.
    expect(deriveTraceId(base)).toBe(deriveTraceId(base));
    expect(deriveTraceId(base)).not.toBe(deriveTraceId({ ...base, paymentDigest: "a".repeat(64) }));
  });

  it("is deterministic across calls", () => {
    const identity = {
      network: "stellar:testnet",
      payer: "G1",
      payee: "G2",
      asset: "C1",
      amount: "100000",
    };
    expect(deriveTraceId(identity)).toBe(deriveTraceId(identity));
  });
});

describe("no stringified diagnosis escapes", () => {
  it("every tool result carries an object under structuredContent", async () => {
    const transport = mockFacilitator({ settle: () => settledReply() });
    const ctx = context(transport);
    const submitted = await submitPayment(submitInput(), ctx);
    const diagnosed = await diagnoseExchange({ requirements: PARSED_REQUIREMENTS }, ctx);
    const traced = readTrace({ traceId: "x402:anything" }, ctx);
    for (const value of [
      submitOutputSchema.safeParse(
        "structuredContent" in submitted ? submitted.structuredContent : {},
      ),
      diagnosisSchema.safeParse(
        "structuredContent" in diagnosed ? diagnosed.structuredContent : {},
      ),
      traceOutputSchema.safeParse(traced),
    ]) {
      expect(value.success).toBe(true);
    }
    // The only JSON.stringify in the package builds a facilitator request body,
    // never a diagnosis: asserted by the grep recorded in the report.
    if ("structuredContent" in submitted) {
      expect(typeof submitted.structuredContent).toBe("object");
    }
  });

  it("amounts in the output are integer strings, not numbers", async () => {
    const transport = mockFacilitator({ settle: () => settledReply() });
    const result = await submitPayment(submitInput(), context(transport));
    if (!("structuredContent" in result)) throw new Error("expected a diagnosis");
    expect(typeof result.structuredContent.evidence.requestedAmount).toBe("string");
    expect(result.structuredContent.evidence.requestedAmount).toBe("100000");
  });
});
