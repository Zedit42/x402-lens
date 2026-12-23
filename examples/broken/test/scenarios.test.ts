/**
 * The three broken scenarios, diagnosed from their fixtures.
 *
 * These run in CI, always, with no network: the fixtures are what the capture
 * recorded, and diagnose() is pure. What they assert is the whole point of the
 * demo — each real failure maps to the cause a reader would name.
 */

import { describe, expect, it } from "vitest";

import { diagnose, readPaymentResponseHeader } from "@x402-lens/core";

import {
  exchangeFromFixture,
  readFixture,
  RECONCILED_SCENARIO,
  SCENARIOS,
  type Scenario,
} from "../src/fixtures.js";

/** The three scenarios the spec asks the demo to show, one cause each. */
const FAILING: ReadonlyArray<{ scenario: Scenario; cause: string }> = [
  { scenario: "missing-trustline", cause: "no_trustline" },
  { scenario: "insufficient-balance", cause: "insufficient_balance" },
  { scenario: "no-payment-response", cause: "payment_response_missing" },
];

/** Where each fixture came from, and whether that is a real testnet capture. */
const ORIGIN: Record<Scenario, { source: string; realTestnet: boolean }> = {
  "missing-trustline": { source: "testnet", realTestnet: true },
  "insufficient-balance": { source: "testnet", realTestnet: true },
  "no-payment-response": { source: "stub-resource-server", realTestnet: false },
  "ledger-success-facilitator-failed": { source: "arranged-ledger-lookup", realTestnet: true },
};

describe("the three broken scenarios, from their recorded fixtures", () => {
  for (const scenario of SCENARIOS) {
    it(`${scenario} says where it came from`, () => {
      const fixture = readFixture(scenario);
      expect(fixture.source).toBe(ORIGIN[scenario].source);
      expect(fixture.realTestnet).toBe(ORIGIN[scenario].realTestnet);
      expect(fixture.scenario).toBe(scenario);
      expect(fixture.summary.length).toBeGreaterThan(40);
    });
  }

  for (const { scenario, cause } of FAILING) {
    it(`${scenario} diagnoses as ${cause}`, async () => {
      const fixture = readFixture(scenario);
      const diagnosis = await diagnose(exchangeFromFixture(fixture));
      expect(diagnosis.outcome).toBe("failed");
      expect(diagnosis.cause).toBe(cause);
      expect(diagnosis.retryable).toBe(false);
      // Every condition is a sentence about a state, never a command.
      expect(diagnosis.condition.length).toBeGreaterThan(20);
      expect(diagnosis.condition).not.toMatch(/^\s*(Run|Execute|Call|Set)\b/u);
    });
  }
});

describe("the case the tool exists for: the ledger disagrees with the facilitator", () => {
  it("reports ok, no cause, not retryable, with the contradiction in evidence", async () => {
    const fixture = readFixture(RECONCILED_SCENARIO);
    const diagnosis = await diagnose(exchangeFromFixture(fixture));

    // The facilitator said the settlement failed and named a hash. The ledger
    // recorded that hash as successful. The payment was made; there is no
    // failure to name and nothing further to pay.
    expect(diagnosis.outcome).toBe("ok");
    expect(diagnosis.cause).toBeNull();
    expect(diagnosis.retryable).toBe(false);

    expect(diagnosis.evidence.facilitatorContradictedLedger).toBe(true);
    expect(diagnosis.evidence.facilitatorReason).toBe("settle_exact_stellar_transaction_failed");
    expect(diagnosis.settlement.resolved).toBe(true);
    expect(diagnosis.settlement.resolvedBy).toBe("ledger");
    expect(diagnosis.settlement.ledgerOutcome).toBe("success");
    expect(diagnosis.transaction).toBe(fixture.facilitator?.transaction ?? null);
    expect(diagnosis.condition).toContain(String(diagnosis.transaction));
    expect(diagnosis.condition.toLowerCase()).toContain("successful");
  });

  it("says in one line that the settlement is real and the reply is arranged", () => {
    const fixture = readFixture(RECONCILED_SCENARIO);
    // The ledger side is a real testnet transaction with the x402 exact shape;
    // the facilitator reply was constructed, because no facilitator is known to
    // have reported a failure for it.
    expect(fixture.realTestnet).toBe(true);
    expect(fixture.source).toBe("arranged-ledger-lookup");
    expect(fixture.summary).toContain("Real x402-shaped settlement on testnet");
    expect(fixture.summary).toContain("The facilitator reply is arranged");
    expect(fixture.summary).not.toContain("not captured");
    // The reply is constructed; the ledger read is the recorded resolution.
    expect(fixture.facilitator?.success).toBe(false);
    expect(fixture.resolution?.resolvedBy).toBe("ledger");
    expect(fixture.resolution?.ledgerOutcome).toBe("success");
    expect(fixture.ledger).toBe(6389637);
    expect(fixture.requirements.assetCode).toBe("XLM");
    expect(fixture.requirements.amount).toBe("10000000");
  });

  it("would be settlement_pending, not ok, without the ledger resolution", async () => {
    const fixture = readFixture(RECONCILED_SCENARIO);
    const exchange = exchangeFromFixture(fixture);
    const diagnosis = await diagnose({ ...exchange, resolution: null });
    // Same reply, no reconciliation: the hash is a claim nobody checked, so the
    // gate holds the outcome at pending and refuses to call it retryable.
    expect(diagnosis.outcome).toBe("settlement_pending");
    expect(diagnosis.retryable).toBe(false);
    expect(diagnosis.cause).toBe("settlement_pending");
  });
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
