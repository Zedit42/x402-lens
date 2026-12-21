/**
 * The contract every TraceStore must satisfy.
 *
 * Both implementations — the SQLite one and the in-memory one — run this exact
 * suite, so swapping storage cannot silently change what a caller sees. The
 * suite takes a factory rather than a store so each test gets a fresh one and
 * the implementations cannot share state through the suite itself.
 */

import { describe, expect, it } from "vitest";

import type { StoredAttempt, Trace, TraceStore } from "@x402-lens/core";

import { makeDiagnosis } from "../helpers/diagnosis.js";
import { buildSeed } from "../helpers/seed.js";

/** What the contract needs from a factory: a store, plus how to close it. */
export type StoreFactory = () => Promise<{
  store: TraceStore;
  /** Property, not method: the suite destructures it, so `this` must not matter. */
  done: () => Promise<void> | void;
}>;

const AT = "2026-12-22T10:00:00.000Z";

/**
 * Runs the shared contract against one factory.
 *
 * @param name - Label for the suite, e.g. `sqlite` or `memory`.
 * @param make - Builds a fresh store for one test.
 */
export function traceStoreContract(name: string, make: StoreFactory): void {
  describe(`TraceStore contract (${name})`, () => {
    it("stores an attempt and returns it with its sequence and time", async () => {
      const { store, done } = await make();
      try {
        const diagnosis = makeDiagnosis({ traceId: "x402:one" });
        const stored = store.append(diagnosis, AT);
        expect(stored.sequence).toBe(1);
        expect(stored.recordedAt).toBe(AT);
        expect(stored.diagnosis.traceId).toBe("x402:one");

        const found = store.attempts("x402:one");
        expect(found).toHaveLength(1);
        expect(found[0]?.diagnosis.outcome).toBe("failed");
        expect(found[0]?.recordedAt).toBe(AT);
      } finally {
        await done();
      }
    });

    it("keeps attempts of one trace in append order with increasing sequences", async () => {
      const { store, done } = await make();
      try {
        store.append(makeDiagnosis({ traceId: "x402:p", outcome: "failed" }), AT);
        store.append(makeDiagnosis({ traceId: "x402:p", outcome: "settlement_pending" }), AT);
        const attempts: StoredAttempt[] = store.attempts("x402:p");
        expect(attempts.map((attempt) => attempt.sequence)).toEqual([1, 2]);
        expect(attempts.map((attempt) => attempt.diagnosis.outcome)).toEqual([
          "failed",
          "settlement_pending",
        ]);
      } finally {
        await done();
      }
    });

    it("separates different traces and lists ids in first-write order", async () => {
      const { store, done } = await make();
      try {
        store.append(makeDiagnosis({ traceId: "x402:a" }), AT);
        store.append(makeDiagnosis({ traceId: "x402:b" }), AT);
        store.append(makeDiagnosis({ traceId: "x402:a" }), AT);
        expect(store.ids()).toEqual(["x402:a", "x402:b"]);
        expect(store.attempts("x402:a")).toHaveLength(2);
        expect(store.attempts("x402:b")).toHaveLength(1);
      } finally {
        await done();
      }
    });

    it("an unknown trace is null for get and empty for attempts", async () => {
      const { store, done } = await make();
      try {
        expect(store.get("x402:nope")).toBeNull();
        expect(store.attempts("x402:nope")).toEqual([]);
      } finally {
        await done();
      }
    });

    it("get returns the trace with every attempt", async () => {
      const { store, done } = await make();
      try {
        store.append(makeDiagnosis({ traceId: "x402:g" }), AT);
        const trace: Trace | null = store.get("x402:g");
        expect(trace?.traceId).toBe("x402:g");
        expect(trace?.attempts).toHaveLength(1);
      } finally {
        await done();
      }
    });

    it("returns copies, so a caller cannot edit a stored attempt", async () => {
      const { store, done } = await make();
      try {
        store.append(makeDiagnosis({ traceId: "x402:c" }), AT);
        const first = store.attempts("x402:c");
        (first[0] as StoredAttempt).recordedAt = "1999-01-01T00:00:00.000Z";
        const second = store.attempts("x402:c");
        expect(second[0]?.recordedAt).toBe(AT);
      } finally {
        await done();
      }
    });

    it("refuses a record carrying a Stellar secret seed, without storing it", async () => {
      const { store, done } = await make();
      try {
        const seeded = makeDiagnosis({
          traceId: "x402:seed",
          condition: `the seed ${buildSeed(7)} was pasted here`,
        });
        expect(() => store.append(seeded, AT)).toThrow(/refused/);
        expect(store.attempts("x402:seed")).toEqual([]);
        expect(store.ids()).toEqual([]);
      } finally {
        await done();
      }
    });
  });
}
