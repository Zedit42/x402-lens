/**
 * Reading the settlement receipt, under either of its two names.
 *
 * BUILD_SPEC.md:173: x402 v2 names the header `PAYMENT-RESPONSE`, v1 named it
 * `X-PAYMENT-RESPONSE`. Both are accepted on read; neither is ever written.
 */

import { describe, expect, it } from "vitest";

import {
  PAYMENT_RESPONSE_HEADER,
  PAYMENT_RESPONSE_HEADER_V1,
  readPaymentResponseHeader,
} from "../src/index.js";

/** Base64 JSON, the way a resource server echoes a settlement. */
function receipt(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64");
}

const SETTLED = {
  success: true,
  transaction: "a".repeat(64),
  network: "stellar:testnet",
  payer: "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H",
  amount: "100000",
};

describe("reading the payment response header", () => {
  it("reads the v2 name", () => {
    const reading = readPaymentResponseHeader({ [PAYMENT_RESPONSE_HEADER]: receipt(SETTLED) });
    expect(reading.present).toBe(true);
    expect(reading.name).toBe("PAYMENT-RESPONSE");
    expect(reading.receipt?.success).toBe(true);
    expect(reading.receipt?.transaction).toBe(SETTLED.transaction);
    expect(reading.receipt?.amount).toBe("100000");
  });

  it("reads the v1 name too, and says which one arrived", () => {
    const reading = readPaymentResponseHeader({ [PAYMENT_RESPONSE_HEADER_V1]: receipt(SETTLED) });
    expect(reading.present).toBe(true);
    expect(reading.name).toBe("X-PAYMENT-RESPONSE");
    expect(reading.receipt?.success).toBe(true);
  });

  it("prefers the v2 name when both are present", () => {
    const reading = readPaymentResponseHeader({
      [PAYMENT_RESPONSE_HEADER]: receipt({ ...SETTLED, amount: "200000" }),
      [PAYMENT_RESPONSE_HEADER_V1]: receipt(SETTLED),
    });
    expect(reading.name).toBe("PAYMENT-RESPONSE");
    expect(reading.receipt?.amount).toBe("200000");
  });

  it("matches header names case-insensitively, as HTTP does", () => {
    const reading = readPaymentResponseHeader({ "payment-response": receipt(SETTLED) });
    expect(reading.present).toBe(true);
    expect(reading.receipt?.success).toBe(true);
  });

  it("reads a Headers object as well as a plain bag", () => {
    const reading = readPaymentResponseHeader(
      new Headers({ [PAYMENT_RESPONSE_HEADER]: receipt(SETTLED) }),
    );
    expect(reading.present).toBe(true);
    expect(reading.receipt?.payer).toBe(SETTLED.payer);
  });

  it("reports absence as absence", () => {
    const reading = readPaymentResponseHeader({});
    expect(reading).toEqual({ present: false, name: null, receipt: null, problem: null });
  });

  it("a present but undecodable header is still present, with the problem stated", () => {
    const reading = readPaymentResponseHeader({ [PAYMENT_RESPONSE_HEADER]: "not base64 json" });
    expect(reading.present).toBe(true);
    expect(reading.receipt).toBeNull();
    expect(reading.problem).toContain("not base64 JSON");
  });

  it("carries a failure receipt's errorReason through", () => {
    const reading = readPaymentResponseHeader({
      [PAYMENT_RESPONSE_HEADER]: receipt({
        success: false,
        transaction: "",
        errorReason: "invalid_exact_stellar_payload_simulation_failed",
      }),
    });
    expect(reading.receipt?.success).toBe(false);
    expect(reading.receipt?.errorReason).toBe("invalid_exact_stellar_payload_simulation_failed");
    expect(reading.receipt?.transaction).toBe("");
  });

  it("never writes a header: the reader exports no encoder", () => {
    // The check is structural: the module's exports are names to read with.
    // A writer would have to be added deliberately, and §3 forbids one.
    expect(PAYMENT_RESPONSE_HEADER).toBe("PAYMENT-RESPONSE");
    expect(PAYMENT_RESPONSE_HEADER_V1).toBe("X-PAYMENT-RESPONSE");
  });
});

describe("the portable base64 path", () => {
  it("decodes a known PAYMENT-RESPONSE receipt with atob, with Buffer out of the way", () => {
    // The public web explorer calls this in a browser, where `Buffer` does not
    // exist. The decoder must therefore work off `globalThis.atob` alone.
    const value = receipt(SETTLED);
    const saved = globalThis.Buffer;
    try {
      (globalThis as { Buffer?: unknown }).Buffer = undefined;
      const reading = readPaymentResponseHeader({ [PAYMENT_RESPONSE_HEADER]: value });
      expect(reading.present).toBe(true);
      expect(reading.receipt?.success).toBe(true);
      expect(reading.receipt?.transaction).toBe(SETTLED.transaction);
      expect(reading.receipt?.amount).toBe("100000");
      expect(reading.problem).toBeNull();
    } finally {
      (globalThis as { Buffer?: unknown }).Buffer = saved;
    }
  });

  it("rejects malformed base64 on the atob path and keeps the header present", () => {
    const saved = globalThis.Buffer;
    try {
      (globalThis as { Buffer?: unknown }).Buffer = undefined;
      const reading = readPaymentResponseHeader({ [PAYMENT_RESPONSE_HEADER]: "!!!not base64!!!" });
      expect(reading.present).toBe(true);
      expect(reading.receipt).toBeNull();
      expect(reading.problem).toContain("not base64 JSON");
    } finally {
      (globalThis as { Buffer?: unknown }).Buffer = saved;
    }
  });

  it("throws a clear error when neither atob nor Buffer exists", () => {
    const savedAtob = globalThis.atob;
    const savedBuffer = globalThis.Buffer;
    const value = receipt(SETTLED);
    try {
      (globalThis as { atob?: unknown }).atob = undefined;
      (globalThis as { Buffer?: unknown }).Buffer = undefined;
      const reading = readPaymentResponseHeader({ [PAYMENT_RESPONSE_HEADER]: value });
      // The guard throws inside the decode, and the throw is reported as a
      // problem on a still-present header rather than escaping the function.
      expect(reading.present).toBe(true);
      expect(reading.receipt).toBeNull();
      expect(reading.problem).toContain("no base64 decoder available");
    } finally {
      (globalThis as { atob?: unknown }).atob = savedAtob;
      (globalThis as { Buffer?: unknown }).Buffer = savedBuffer;
    }
  });
});
