/**
 * The three broken scenarios, diagnosed from their fixtures.
 *
 * These run in CI, always, with no network: the fixtures are what the capture
 * recorded, and diagnose() is pure. What they assert is the whole point of the
 * demo — each real failure maps to the cause a reader would name.
 */

import { describe, expect, it } from "vitest";

import { diagnose, readPaymentResponseHeader } from "@x402-lens/core";

import { exchangeFromFixture, readFixture, SCENARIOS, type Scenario } from "../src/fixtures.js";

const EXPECTED: Record<Scenario, string | null> = {
  "missing-trustline": "no_trustline",
  "insufficient-balance": "insufficient_balance",
  "no-payment-response": "payment_response_missing",
};

describe("the three scenarios, from their recorded fixtures", () => {
  for (const scenario of SCENARIOS) {
    it(`${scenario} diagnoses as ${String(EXPECTED[scenario])}`, async () => {
      const fixture = readFixture(scenario);
      const diagnosis = await diagnose(exchangeFromFixture(fixture));
      expect(diagnosis.outcome).toBe("failed");
      expect(diagnosis.cause).toBe(EXPECTED[scenario]);
      expect(diagnosis.retryable).toBe(false);
      // Every condition is a sentence about a state, never a command.
      expect(diagnosis.condition.length).toBeGreaterThan(20);
      expect(diagnosis.condition).not.toMatch(/^\s*(Run|Execute|Call|Set)\b/u);
    });

    it(`${scenario} says where it came from`, () => {
      const fixture = readFixture(scenario);
      expect(fixture.source).toBe(
        scenario === "no-payment-response" ? "stub-resource-server" : "testnet",
      );
      expect(fixture.realTestnet).toBe(scenario !== "no-payment-response");
      expect(fixture.scenario).toBe(scenario);
      expect(fixture.summary.length).toBeGreaterThan(40);
    });
  }
});

describe("what the fixtures record", () => {
  it("the missing-trustline fixture names the account and asset from the testnet error", () => {
    const fixture = readFixture("missing-trustline");
    expect(fixture.clientException?.name).toBe("TrustlineMissingError");
    expect(fixture.clientException?.account).toBe(fixture.requirements.payer);
    expect(fixture.clientException?.asset).toBe(fixture.requirements.asset);
    expect(fixture.ledger).toBeGreaterThan(0);
  });

  it("the insufficient-balance fixture asks for more than the account holds", () => {
    const fixture = readFixture("insufficient-balance");
    expect(fixture.clientException?.name).toBe("InsufficientBalanceError");
    // 500000 requested against a trustline holding 100000: the fixture is
    // deliberately short by 400000 stroops.
    expect(fixture.requirements.amount).toBe("500000");
    expect(fixture.clientException?.cause).toContain("Error(Contract");
  });

  it("the no-payment-response fixture carries no receipt header under either name", () => {
    const fixture = readFixture("no-payment-response");
    expect(fixture.paymentResponseHeaderPresent).toBe(false);
    expect(fixture.paymentResponseHeaderName).toBeNull();
    const reading = readPaymentResponseHeader({});
    expect(reading.present).toBe(false);
  });

  it("no fixture carries a signature, a seed or a signed envelope", () => {
    for (const scenario of SCENARIOS) {
      const text = JSON.stringify(readFixture(scenario));
      expect(text).not.toMatch(/\bS[A-Z2-7]{55}\b/u);
      expect(text).not.toContain("signature");
      expect(text).not.toContain('transaction": "AAAA');
    }
  });
});

describe("the two header names are both readable", () => {
  it("reads a v2 PAYMENT-RESPONSE receipt", () => {
    const encoded = Buffer.from(
      JSON.stringify({ success: true, transaction: "b".repeat(64), network: "stellar:testnet" }),
      "utf8",
    ).toString("base64");
    const reading = readPaymentResponseHeader({ "PAYMENT-RESPONSE": encoded });
    expect(reading.present).toBe(true);
    expect(reading.name).toBe("PAYMENT-RESPONSE");
    expect(reading.receipt?.success).toBe(true);
  });

  it("reads a v1 X-PAYMENT-RESPONSE receipt", () => {
    const encoded = Buffer.from(
      JSON.stringify({
        success: false,
        errorReason: "invalid_exact_stellar_payload_simulation_failed",
      }),
      "utf8",
    ).toString("base64");
    const reading = readPaymentResponseHeader({ "X-PAYMENT-RESPONSE": encoded });
    expect(reading.present).toBe(true);
    expect(reading.name).toBe("X-PAYMENT-RESPONSE");
    expect(reading.receipt?.errorReason).toBe("invalid_exact_stellar_payload_simulation_failed");
  });
});
