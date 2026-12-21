import { describe, expect, it } from "vitest";
import {
  CAUSES,
  CAUSE_TABLE,
  CODE_TO_CAUSE,
  SPEC_RETRYABLE_CAUSES,
  TABLE_RETRYABLE_CAUSES,
  conditionShapeViolations,
  isConditionShaped,
  renderCondition,
} from "../src/index.js";

describe("cause table coverage", () => {
  it("has exactly one row per member of the closed Cause set", () => {
    expect(Object.keys(CAUSE_TABLE).sort()).toEqual([...CAUSES].sort());
  });

  it("every row carries a stage in the stage set", () => {
    for (const cause of CAUSES) {
      expect(["challenge", "sign", "verify", "settle", "confirm", "deliver"]).toContain(
        CAUSE_TABLE[cause].stage,
      );
    }
  });

  it("every row's condition template renders into a condition-shaped sentence", () => {
    for (const cause of CAUSES) {
      const rendered = renderCondition(CAUSE_TABLE[cause].condition, {});
      expect(conditionShapeViolations(rendered)).toEqual([]);
      expect(isConditionShaped(rendered)).toBe(true);
    }
  });

  it("every rendered condition stays shaped once addresses are substituted", () => {
    const values = {
      account: "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H",
      asset: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
      amount: "1000000",
      network: "stellar:testnet",
      hash: "a".repeat(64),
    };
    for (const cause of CAUSES) {
      const rendered = renderCondition(CAUSE_TABLE[cause].condition, values);
      expect(conditionShapeViolations(rendered)).toEqual([]);
    }
  });

  it("no condition template is an instruction", () => {
    for (const cause of CAUSES) {
      expect(isConditionShaped(renderCondition(CAUSE_TABLE[cause].condition, {}))).toBe(true);
    }
  });
});

describe("spec retryable causes", () => {
  it("lists the three causes BUILD_SPEC.md calls retryable", () => {
    expect([...SPEC_RETRYABLE_CAUSES]).toEqual([
      "settlement_pending",
      "facilitator_unreachable",
      "auth_entry_expired",
    ]);
  });

  it("the table marks exactly two causes retryable", () => {
    expect([...TABLE_RETRYABLE_CAUSES].sort()).toEqual([
      "auth_entry_expired",
      "facilitator_unreachable",
    ]);
  });

  it("differs from the spec list by settlement_pending only", () => {
    const spec = new Set<string>(SPEC_RETRYABLE_CAUSES);
    const table = new Set<string>(TABLE_RETRYABLE_CAUSES);
    const onlyInSpec = [...spec].filter((c) => !table.has(c));
    expect(onlyInSpec).toEqual(["settlement_pending"]);
  });

  it("spec lists three and not more", () => {
    expect(SPEC_RETRYABLE_CAUSES).toHaveLength(3);
  });
});

describe("facilitator code table", () => {
  it("maps every observed 2.34.0 reason string to a member of the closed set", () => {
    for (const cause of Object.values(CODE_TO_CAUSE)) {
      expect(CAUSES).toContain(cause);
    }
  });

  it("has no code mapped to settlement_pending except the two hash-carrying settle codes", () => {
    const pending = Object.entries(CODE_TO_CAUSE)
      .filter(([, cause]) => cause === "settlement_pending")
      .map(([code]) => code)
      .sort();
    expect(pending).toEqual(["settle_exact_stellar_transaction_failed", "unexpected_settle_error"]);
  });

  it("maps the retryable submission code to facilitator_unreachable, as the table records", () => {
    // Our mapping, not the spec's: spec 5 has no member for RPC TRY_AGAIN_LATER.
    // Recorded in docs/SDK_NOTES.md 11; the raw code stays in the evidence.
    expect(CODE_TO_CAUSE["settle_exact_stellar_transaction_submission_retryable"]).toBe(
      "facilitator_unreachable",
    );
  });

  it("maps simulation_failed to unknown so probes, not the code, decide", () => {
    expect(CODE_TO_CAUSE["invalid_exact_stellar_payload_simulation_failed"]).toBe("unknown");
  });

  it("has no facilitator code for spend_cap_exceeded, because 2.34.0 emits none", () => {
    // The cause is reachable, but only through a client exception: @x402/core
    // refuses the request in spendControls and throws an untyped Error before
    // any facilitator call. No reason string on the wire maps to it, so the
    // code table must stay free of it (docs/SDK_NOTES.md 13).
    expect(Object.values(CODE_TO_CAUSE)).not.toContain("spend_cap_exceeded");
  });
});
