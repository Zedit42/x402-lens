import { describe, expect, it } from "vitest";
import { findSeedPaths, isStellarSecretSeed } from "@x402-lens/core";
import { buildSeed } from "./helpers/seed.js";

import { diagnoseExchange, refuseSeed, submitPayment } from "../src/index.js";
import { InMemoryTraceStore } from "../src/index.js";
import {
  PAYMENT_PAYLOAD,
  PAYMENT_REQUIREMENTS,
  PARSED_REQUIREMENTS,
  jsonReply,
  mockFacilitator,
} from "./helpers/mock-facilitator.js";

const SEED = buildSeed(7);

describe("strkey seed rule", () => {
  it("accepts a checksum-valid seed and rejects a bare S… string", () => {
    expect(SEED).toHaveLength(56);
    expect(isStellarSecretSeed(SEED)).toBe(true);
    expect(isStellarSecretSeed("S" + "A".repeat(55))).toBe(false);
  });

  it("finds the path of a seed nested in an object", () => {
    const findings = findSeedPaths({ paymentPayload: { payload: { transaction: SEED } } });
    expect(findings.map((finding) => finding.path)).toEqual(["paymentPayload.payload.transaction"]);
  });
});

describe("seed refusal at the tool boundary", () => {
  it("refuses input carrying a seed and names only the field", async () => {
    const result = await diagnoseExchange(
      {
        clientException: { name: "Error", message: SEED, account: null, asset: null, cause: null },
      },
      { store: new InMemoryTraceStore() },
    );
    expect("refused" in result).toBe(true);
    if ("refused" in result) {
      expect(result.reason).toBe("stellar_secret_seed");
      expect(result.fields).toEqual(["clientException.message"]);
      // The value itself must appear nowhere in the refusal.
      expect(JSON.stringify(result)).not.toContain(SEED);
    }
  });

  it("stores nothing and makes no call when a seed is supplied to x402_submit", async () => {
    const transport = mockFacilitator({ settle: () => jsonReply({ success: true }) });
    const store = new InMemoryTraceStore();
    const result = await submitPayment(
      {
        facilitatorUrl: "https://facilitator.invalid",
        network: "stellar:testnet",
        endpoint: "settle",
        paymentPayload: { ...PAYMENT_PAYLOAD, seed: SEED },
        paymentRequirements: PAYMENT_REQUIREMENTS,
        requirements: PARSED_REQUIREMENTS,
      },
      { store, fetchImpl: transport.fetch },
    );
    expect("refused" in result).toBe(true);
    expect(transport.totalCalls()).toBe(0);
    expect(store.ids()).toEqual([]);
    expect(JSON.stringify(result)).not.toContain(SEED);
  });

  it("a clean input is not refused", () => {
    expect(refuseSeed({ paymentPayload: PAYMENT_PAYLOAD })).toBeNull();
  });
});
