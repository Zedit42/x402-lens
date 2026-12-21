import { describe, expect, it } from "vitest";
import {
  CAUSES,
  CAUSE_TABLE,
  CODE_TO_CAUSE,
  SUBMISSION_RETRYABLE_CODE,
  diagnose,
  isConditionShaped,
  resolveRetryable,
} from "../src/index.js";
import { HASH, exchange, resolution, settle } from "./helpers/fixtures.js";

/** extra.retryable variants: absent, true, false. */
const EXTRA_VARIANTS: Array<Record<string, unknown> | null> = [
  null,
  { rpcStatus: "TRY_AGAIN_LATER", retryable: true },
  { rpcStatus: "TRY_AGAIN_LATER", retryable: false },
];

/** Resolution variants: none supplied, ledger says failed, ledger says success. */
function resolutionVariant(kind: "none" | "failed" | "success", hash: string | null) {
  if (kind === "none") {
    return null;
  }
  return resolution({
    hash,
    resolved: true,
    resolvedBy: "ledger",
    ledgerOutcome: kind === "success" ? "success" : "failed",
  });
}

const HASH_VARIANTS = [HASH, ""] as const;
const RESOLUTION_KINDS = ["none", "failed", "success"] as const;
const CODES = Object.keys(CODE_TO_CAUSE);

describe("double-payment invariants over the full input cross-product", () => {
  it("holds for every code x hash x resolution x extra.retryable combination", async () => {
    let combinations = 0;
    let pendings = 0;
    let retryables = 0;

    for (const code of CODES) {
      for (const hash of HASH_VARIANTS) {
        for (const kind of RESOLUTION_KINDS) {
          for (const extra of EXTRA_VARIANTS) {
            combinations += 1;
            const d = await diagnose(
              exchange({
                facilitator: settle({
                  success: false,
                  errorReason: code,
                  transaction: hash,
                  extra,
                }),
                resolution: resolutionVariant(kind, hash === "" ? null : hash),
              }),
            );

            if (d.outcome === "settlement_pending") {
              pendings += 1;
              // Invariant 1: a pending settlement is never retryable.
              expect({ code, hash: !!hash, kind, d: d.retryable }).toEqual({
                code,
                hash: !!hash,
                kind,
                d: false,
              });
              // Invariant 1b: pending always carries the settlement_pending cause.
              expect(d.cause).toBe("settlement_pending");
            }

            // Invariant 2: an unresolved broadcast hash is never reported failed.
            if (hash !== "" && d.settlement.resolved !== true) {
              expect(d.outcome).not.toBe("failed");
            }

            // Invariant 3: retryable only ever comes from a cause the table
            // itself marks retryable, and never from a null cause.
            if (d.retryable) {
              retryables += 1;
              expect(d.cause).not.toBeNull();
              expect(d.cause === null ? false : CAUSE_TABLE[d.cause].retryable).toBe(true);
            }

            // Invariant 4: every condition is a condition, not an instruction.
            expect(isConditionShaped(d.condition)).toBe(true);
          }
        }
      }
    }

    // Derived from the code table itself, so adding a code cannot silently
    // leave a stale literal here.
    expect(combinations).toBe(Object.keys(CODE_TO_CAUSE).length * 2 * 3 * 3);
    expect(pendings).toBeGreaterThan(0);
    expect(retryables).toBeGreaterThan(0);
  });

  it("holds for the submission-retryable code across all extra.retryable values", async () => {
    expect(SUBMISSION_RETRYABLE_CODE).toBe("settle_exact_stellar_transaction_submission_retryable");
    for (const extra of EXTRA_VARIANTS) {
      const d = await diagnose(
        exchange({
          facilitator: settle({
            errorReason: SUBMISSION_RETRYABLE_CODE,
            transaction: "",
            extra,
          }),
        }),
      );
      expect(d.retryable).toBe(extra?.["retryable"] === true);
    }
  });

  it("no code that maps to a non-retryable cause ever produces retryable=true", async () => {
    for (const cause of CAUSES) {
      if (cause === "facilitator_unreachable" || cause === "auth_entry_expired") {
        continue;
      }
      for (const code of CODES) {
        if (CODE_TO_CAUSE[code] !== cause) {
          continue;
        }
        for (const extra of EXTRA_VARIANTS) {
          const d = await diagnose(
            exchange({
              facilitator: settle({ errorReason: code, transaction: "", extra }),
            }),
          );
          expect(d.retryable).toBe(false);
        }
      }
    }
  });
});

describe("resolveRetryable is the single gate", () => {
  it("never raises a suggestion", () => {
    for (const suggested of [true, false]) {
      for (const outcome of ["ok", "failed", "settlement_pending"] as const) {
        for (const resolved of [true, false]) {
          for (const hashPresent of [true, false]) {
            const got = resolveRetryable({
              suggested,
              outcome,
              settlement: {
                hash: hashPresent ? HASH : null,
                resolved,
                resolvedBy: resolved ? "ledger" : "absent",
                ledgerOutcome: null,
              },
              hashPresent,
            });
            if (!suggested) {
              expect(got).toBe(false);
            }
          }
        }
      }
    }
  });

  it("forces false on a pending outcome whatever the suggestion", () => {
    expect(
      resolveRetryable({
        suggested: true,
        outcome: "settlement_pending",
        settlement: { hash: HASH, resolved: false, resolvedBy: "absent", ledgerOutcome: null },
        hashPresent: true,
      }),
    ).toBe(false);
  });

  it("forces false for an unresolved broadcast hash", () => {
    expect(
      resolveRetryable({
        suggested: true,
        outcome: "failed",
        settlement: { hash: HASH, resolved: false, resolvedBy: "absent", ledgerOutcome: null },
        hashPresent: true,
      }),
    ).toBe(false);
  });

  it("passes a true suggestion through when nothing is in flight", () => {
    expect(
      resolveRetryable({
        suggested: true,
        outcome: "failed",
        settlement: { hash: null, resolved: false, resolvedBy: "absent", ledgerOutcome: null },
        hashPresent: false,
      }),
    ).toBe(true);
  });
});
