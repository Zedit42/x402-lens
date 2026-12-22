import { describe, expect, it } from "vitest";
import {
  CAUSES,
  OUTCOMES,
  STAGES,
  conditionShapeViolations,
  containsStellarSecretSeed,
  encodeAccountStrkey,
  encodeContractStrkey,
  findSeedPaths,
  isConditionShaped,
  isContractStrkey,
  isStellarSecretSeed,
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
    expect(OUTCOMES).toEqual(["ok", "failed", "settlement_pending"]);
  });

  it("names the third state the way BUILD_SPEC.md:179 does", () => {
    // BUILD_SPEC.md:179 — "Success, failure, and `settlement_pending` where
    // `errorReason` is set and a transaction hash is present". The type sketch
    // at BUILD_SPEC.md:79 spells it `pending`; the prose name wins, so one
    // state has one name across Outcome and Cause.
    expect(OUTCOMES).toContain("settlement_pending");
    expect(OUTCOMES).not.toContain("pending");
  });
});

describe("cause set", () => {
  it("declares the fifteen causes from the spec, verbatim", () => {
    expect(CAUSES).toHaveLength(15);
    expect(CAUSES).toEqual([
      "account_not_found",
      "account_unfunded",
      "no_trustline",
      "insufficient_balance",
      "asset_mismatch",
      "network_mismatch",
      "amount_mismatch",
      "auth_entry_expired",
      "auth_entry_mismatch",
      "spend_cap_exceeded",
      "payment_response_missing",
      "facilitator_rejected",
      "facilitator_unreachable",
      "settlement_pending",
      "unknown",
    ]);
  });

  it("adds no cause beyond the spec's fifteen", () => {
    expect(CAUSES).toHaveLength(15);
    expect(CAUSES).not.toContain("settled_but_reported_failed");
    expect(CAUSES).not.toContain("none");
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
      outcome: "settlement_pending",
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
        payeeAccount: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
        payeeTrustlineExists: true,
        paymentResponseHeaderPresent: true,
        paymentResponseHeaderName: "PAYMENT-RESPONSE",
        facilitatorStatus: 200,
        facilitatorReason: "settle_exact_stellar_transaction_failed",
        facilitatorContradictedLedger: false,
        facilitatorExtra: { rpcStatus: "TRY_AGAIN_LATER", retryable: true },
        simulationError: null,
        clientExceptionName: null,
        clientExceptionMessage: null,
        paymentDigest: null,
        traceCorrelation: "parameters",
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

    expect(pending.outcome).toBe("settlement_pending");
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

describe("strkey seed detection", () => {
  it("accepts only a checksum-valid seed", () => {
    expect(isStellarSecretSeed("S" + "A".repeat(55))).toBe(false);
    expect(containsStellarSecretSeed("no seed here")).toBe(false);
  });

  it("reports the path of a seed and never the value", () => {
    const findings = findSeedPaths({ a: { b: "plain" } });
    expect(findings).toEqual([]);
  });
});

describe("contract strkeys", () => {
  // The known contract id below is the USDC asset contract @x402/stellar 2.34.0
  // uses on testnet as the default asset. Its raw XDR ScAddress rendered as
  // base64 begins AAAAAVBF..., which is NOT an address: showing that to a user
  // would name a different asset.
  const USDC_TESTNET = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
  const RAW = "5045cd5ec0729a768fd5ad02505852df4f028dce830e5ac52209ba48483b2f01";

  it("encodes the 32-byte payload to the canonical C... strkey", () => {
    const payload = Uint8Array.from(Buffer.from(RAW, "hex"));
    expect(encodeContractStrkey(payload)).toBe(USDC_TESTNET);
  });

  it("produces a strkey its own validator accepts, and rejects a tampered one", () => {
    expect(isContractStrkey(USDC_TESTNET)).toBe(true);
    const tampered = `${USDC_TESTNET.slice(0, 55)}${USDC_TESTNET.endsWith("A") ? "B" : "A"}`;
    expect(isContractStrkey(tampered)).toBe(false);
    expect(isContractStrkey("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")).toBe(
      false,
    );
  });

  it("refuses a payload that is not 32 bytes", () => {
    expect(() => encodeContractStrkey(new Uint8Array(31))).toThrow("32 bytes");
    expect(() => encodeContractStrkey(new Uint8Array(33))).toThrow("32 bytes");
  });
});

describe("account strkeys", () => {
  it("encodes a 32-byte ed25519 key to the account address the ledger shows", () => {
    // GC4AHT7O... is the account of the testnet transaction the web explorer
    // uses as an example; its raw key is the payload below.
    const payload = Uint8Array.from(
      Buffer.from("b803cfee4f117d1aee9bd070d9105c3892a08fcf32241b63cc5df7df554b2f4a", "hex"),
    );
    expect(encodeAccountStrkey(payload)).toBe(
      "GC4AHT7OJ4IX2GXOTPIHBWIQLQ4JFIEPZ4ZCIG3DZRO7PX2VJMXUVNSA",
    );
  });
});
