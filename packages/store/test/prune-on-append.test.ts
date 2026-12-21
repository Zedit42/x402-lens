/**
 * Retention without anyone calling `prune()`.
 *
 * The spec asks for a store that bounds itself (BUILD_SPEC.md:195), so the
 * retention pass runs at the end of every `append()`. These tests never call
 * `prune()`: they append until a limit is crossed and then look at what is
 * still on disk. An unbounded store would grow forever here; a bounded one
 * stays under the cap it was configured with.
 *
 * The clock is injected throughout, so no test waits for wall time.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { SqliteTraceStore } from "../src/index.js";
import { makeDiagnosis } from "./helpers/diagnosis.js";

const dirs: string[] = [];
const T0 = 1_800_000_000_000;
const HOUR = 60 * 60 * 1000;

function freshPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "x402-lens-prune-"));
  dirs.push(dir);
  return join(dir, "traces.sqlite");
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("retention runs on append", () => {
  it("stays under the trace cap after 1200 appended payments, with no prune() call", () => {
    let clock = T0;
    const store = new SqliteTraceStore({
      path: freshPath(),
      now: () => clock,
      retention: { maxTraces: 200 },
    });
    try {
      for (let i = 0; i < 1200; i += 1) {
        clock = T0 + i;
        store.append(makeDiagnosis({ traceId: `x402:t${String(i)}` }));
      }
      // Nothing called prune(): the cap held anyway.
      expect(store.traceCount()).toBeLessThanOrEqual(200);
      expect(store.ids()).toHaveLength(200);
      expect(store.rowCount()).toBe(200);
      // The survivors are the newest ones, in write order.
      expect(store.ids()[0]).toBe("x402:t1000");
      expect(store.ids().at(-1)).toBe("x402:t1199");
    } finally {
      store.close();
    }
  });

  it("stays under the byte cap after 1200 appended payments, with no prune() call", () => {
    // Measured on a record with the same traceId shape the loop writes, so the
    // cap is compared against the size actually stored.
    const one = Buffer.byteLength(JSON.stringify(makeDiagnosis({ traceId: "x402:b000" })), "utf8");
    const store = new SqliteTraceStore({
      path: freshPath(),
      now: () => T0,
      retention: { maxBytes: one * 50 },
    });
    try {
      for (let i = 0; i < 1200; i += 1) {
        store.append(makeDiagnosis({ traceId: `x402:b${String(i)}` }));
      }
      expect(store.byteCount()).toBeLessThanOrEqual(one * 50);
      expect(store.traceCount()).toBeLessThanOrEqual(50);
      expect(store.rowCount()).toBe(store.traceCount());
    } finally {
      store.close();
    }
  });

  it("stays under the byte cap with multi-byte condition text too", () => {
    const sample = makeDiagnosis({
      condition: "Hesap bu varlık için trustline taşımıyor — ödeme yapılamaz.",
    });
    const one = Buffer.byteLength(JSON.stringify(sample), "utf8");
    const store = new SqliteTraceStore({
      path: freshPath(),
      now: () => T0,
      retention: { maxBytes: one * 10 },
    });
    try {
      for (let i = 0; i < 300; i += 1) {
        store.append({ ...sample, traceId: `x402:u${String(i)}` });
      }
      // Bytes, not characters: the cap is enforced on the stored size.
      expect(store.byteCount()).toBeLessThanOrEqual(one * 10);
      expect(store.traceCount()).toBeLessThanOrEqual(10);
    } finally {
      store.close();
    }
  });

  it("drops an aged-out trace on the next append, without a prune() call", () => {
    let clock = T0;
    const store = new SqliteTraceStore({
      path: freshPath(),
      now: () => clock,
      retention: { maxAgeMs: 24 * HOUR },
    });
    try {
      store.append(makeDiagnosis({ traceId: "x402:old" }));
      clock = T0 + 25 * HOUR;
      store.append(makeDiagnosis({ traceId: "x402:new" }));
      expect(store.ids()).toEqual(["x402:new"]);
      expect(store.attempts("x402:old")).toEqual([]);
    } finally {
      store.close();
    }
  });

  it("keeps a trace whole: a dropped payment loses every attempt at once", () => {
    let clock = T0;
    const store = new SqliteTraceStore({
      path: freshPath(),
      now: () => clock,
      retention: { maxAgeMs: 24 * HOUR },
    });
    try {
      store.append(makeDiagnosis({ traceId: "x402:old" }));
      store.append(makeDiagnosis({ traceId: "x402:old" }));
      store.append(makeDiagnosis({ traceId: "x402:old" }));
      expect(store.rowCount()).toBe(3);
      clock = T0 + 25 * HOUR;
      store.append(makeDiagnosis({ traceId: "x402:new" }));
      expect(store.attempts("x402:old")).toEqual([]);
      expect(store.rowCount()).toBe(1);
    } finally {
      store.close();
    }
  });

  it("returns the sequence of the row it wrote even when the same append pruned it away", () => {
    const store = new SqliteTraceStore({
      path: freshPath(),
      now: () => T0,
      retention: { maxTraces: 1 },
    });
    try {
      store.append(makeDiagnosis({ traceId: "x402:a" }));
      // The second append leaves one trace behind: its own.
      const stored = store.append(makeDiagnosis({ traceId: "x402:b" }));
      expect(stored.sequence).toBe(2);
      expect(store.ids()).toEqual(["x402:b"]);
    } finally {
      store.close();
    }
  });

  it("the running totals agree with the database after a thousand appends", () => {
    let clock = T0;
    const store = new SqliteTraceStore({
      path: freshPath(),
      now: () => clock,
      retention: { maxTraces: 25, maxBytes: 1024 * 1024, maxAgeMs: 7 * 24 * HOUR },
    });
    try {
      for (let i = 0; i < 1000; i += 1) {
        clock = T0 + i * 1000;
        store.append(makeDiagnosis({ traceId: `x402:r${String(i % 60)}` }));
      }
      // Counts read back through SQL must match what retention believed.
      expect(store.traceCount()).toBeLessThanOrEqual(25);
      expect(store.rowCount()).toBeGreaterThan(0);
      expect(store.ids().length).toBe(store.traceCount());
    } finally {
      store.close();
    }
  });
});
