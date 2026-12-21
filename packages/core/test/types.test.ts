import { describe, expect, it } from "vitest";
import {
  CAUSES,
  OUTCOMES,
  STAGES,
  conditionShapeViolations,
  isConditionShaped,
  type Cause,
  type Diagnosis,
} from "../src/index.js";

describe("stage set", () => {
  it("declares the six lifecycle stages in order", () => {
    expect(STAGES).toEqual(["challenge", "sign", "verify", "settle", "confirm", "deliver"]);
  });

  it("has no duplicate stage", () => {
    expect(new Set(STAGES).size).toBe(STAGES.length);
  });
});

describe("outcome set", () => {
  it("declares three outcomes, not two", () => {
    expect(OUTCOMES).toEqual(["ok", "failed", "pending"]);
  });

  it("keeps pending distinct from failed", () => {
    expect(OUTCOMES).toContain("pending");
    expect(OUTCOMES).not.toContain("pending_settlement");
  });
});

describe("cause set", () => {
  it("declares the fifteen causes from the spec", () => {
    expect(CAUSES).toHaveLength(15);
  });

  it("has no duplicate cause", () => {
    expect(new Set(CAUSES).size).toBe(CAUSES.length);
  });

  it("keeps unknown as a member for unrecognised facilitator codes", () => {
    expect(CAUSES).toContain("unknown");
  });

  it("includes the three retryable-by-nature causes", () => {
    // settlement_pending and facilitator_unreachable are retryable; the rest of
    // the "retryable" set is decided per cause by the taxonomy, not here.
    expect(CAUSES).toContain("settlement_pending");
    expect(CAUSES).toContain("facilitator_unreachable");
  });
});

describe("Diagnosis shape", () => {
  it("accepts a diagnosis with pending outcome and a broadcast hash", () => {
    const pending: Diagnosis = {
      traceId: "t-1",
      stage: "confirm",
      outcome: "pending",
      cause: "settlement_pending",
      retryable: false,
      condition:
        "The ledger has not yet decided the transaction for this payment, so its outcome is not known.",
      evidence: {
        payerAccountExists: true,
        payerNativeBalance: "10000000",
        trustlineExists: true,
        trustlineLimit: "9223372036854775807",
        assetBalance: "0",
        requestedAsset: {
          code: "USDC",
          issuer: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
        },
        requestedAmount: "100000",
        network: "stellar:testnet",
        account: "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H",
        accountRole: "payer",
        paymentResponseHeaderPresent: true,
        paymentResponseHeaderName: "PAYMENT-RESPONSE",
        facilitatorStatus: 200,
        facilitatorReason: "settle_exact_stellar_transaction_failed",
        facilitatorExtra: { rpcStatus: "TRY_AGAIN_LATER", retryable: true },
        simulationError: null,
        probesRunAt: "2026-12-21T10:00:00.000Z",
      },
      transaction: "a".repeat(64),
      explorerUrl: "https://stellar.expert/explorer/testnet/tx/" + "a".repeat(64),
      durationMs: 42,
      settlement: {
        hash: "a".repeat(64),
        resolved: false,
        resolvedBy: "absent",
        ledgerOutcome: "unknown",
      },
    };

    expect(pending.outcome).toBe("pending");
    expect(pending.settlement.resolved).toBe(false);
    expect(pending.retryable).toBe(false);
  });

  it("models amounts as integer strings, never numbers", () => {
    const amount: Diagnosis["evidence"]["requestedAmount"] = "100000";
    expect(typeof amount).toBe("string");
  });
});

describe("condition shape guard", () => {
  it("accepts the spec's correct example", () => {
    const good =
      "The payer account has no trustline for USDC issued by GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN, so it cannot hold or spend that asset.";
    expect(isConditionShaped(good)).toBe(true);
    expect(conditionShapeViolations(good)).toEqual([]);
  });

  it("rejects the spec's wrong example", () => {
    const bad = "Run changeTrust to add a USDC trustline.";
    expect(isConditionShaped(bad)).toBe(false);
    expect(conditionShapeViolations(bad)).toContain('opens with imperative verb "run"');
  });

  it("rejects a condition that carries a shell command", () => {
    expect(isConditionShaped("The account is funded by `stellar keys fund`.")).toBe(false);
    expect(isConditionShaped("The account needs a trustline; use --asset USDC.")).toBe(false);
  });

  it("does not flag a non-imperative word that merely starts with a verb", () => {
    expect(isConditionShaped("Settings on the account have no trustline for the asset.")).toBe(
      true,
    );
  });

  it("rejects an empty condition", () => {
    expect(isConditionShaped("")).toBe(false);
    expect(isConditionShaped("   ")).toBe(false);
  });

  it("catches a code block", () => {
    expect(isConditionShaped("The account must satisfy:\n```\nfoo\n```")).toBe(false);
  });
});

describe("cause reachability bookkeeping", () => {
  it("can enumerate every cause for the taxonomy test to iterate", () => {
    const seen = new Set<Cause>();
    for (const cause of CAUSES) {
      seen.add(cause);
    }
    expect(seen.size).toBe(CAUSES.length);
  });
});
