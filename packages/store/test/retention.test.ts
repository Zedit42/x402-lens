/**
 * Retention: age, size and count limits, on a fake clock.
 *
 * The clock is injected, so no test waits: a week passes by moving a number.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { DEFAULT_RETENTION, SqliteTraceStore } from "../src/index.js";
import { makeDiagnosis } from "./helpers/diagnosis.js";

const dirs: string[] = [];
const DAY = 24 * 60 * 60 * 1000;
const T0 = 1_800_000_000_000;

function freshPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "x402-lens-retention-"));
  dirs.push(dir);
  return join(dir, "traces.sqlite");
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("retention, driven by hand", () => {
  it("drops traces older than the age limit and keeps the rest whole", () => {
    let clock = T0;
    const store = new SqliteTraceStore({
      path: freshPath(),
      now: () => clock,
      pruneOnAppend: false,
    });
    try {
      store.append(makeDiagnosis({ traceId: "x402:old" }), new Date(T0).toISOString());
      store.append(makeDiagnosis({ traceId: "x402:old" }), new Date(T0 + 1000).toISOString());
      clock = T0 + 10 * DAY;
      store.append(makeDiagnosis({ traceId: "x402:new" }), new Date(clock).toISOString());

      const result = store.prune();
      // The old trace goes entire: both its attempts, not one of them.
      expect(result).toEqual({ droppedTraces: 1, droppedRows: 2 });
      expect(store.ids()).toEqual(["x402:new"]);
      expect(store.attempts("x402:old")).toEqual([]);
    } finally {
      store.close();
    }
  });

  it("keeps a trace that is younger than the age limit", () => {
    const clock = T0 + DEFAULT_RETENTION.maxAgeMs - 1000;
    const store = new SqliteTraceStore({
      path: freshPath(),
      now: () => clock,
      pruneOnAppend: false,
    });
    try {
      store.append(makeDiagnosis({ traceId: "x402:young" }), new Date(T0).toISOString());
      expect(store.prune()).toEqual({ droppedTraces: 0, droppedRows: 0 });
      expect(store.ids()).toEqual(["x402:young"]);
    } finally {
      store.close();
    }
  });

  it("drops the oldest traces when the count limit is exceeded", () => {
    const store = new SqliteTraceStore({
      path: freshPath(),
      now: () => T0,
      retention: { maxTraces: 3 },
      pruneOnAppend: false,
    });
    try {
      for (let i = 0; i < 6; i += 1) {
        store.append(makeDiagnosis({ traceId: `x402:t${String(i)}` }), new Date(T0).toISOString());
      }
      const result = store.prune();
      expect(result.droppedTraces).toBe(3);
      expect(store.ids()).toEqual(["x402:t3", "x402:t4", "x402:t5"]);
    } finally {
      store.close();
    }
  });

  it("drops the oldest traces when the byte limit is exceeded", () => {
    const one = Buffer.byteLength(JSON.stringify(makeDiagnosis({ traceId: "x402:b0" })), "utf8");
    const store = new SqliteTraceStore({
      path: freshPath(),
      now: () => T0,
      retention: { maxBytes: one * 2 + 10 },
      pruneOnAppend: false,
    });
    try {
      for (let i = 0; i < 5; i += 1) {
        store.append(makeDiagnosis({ traceId: `x402:b${String(i)}` }), new Date(T0).toISOString());
      }
      const result = store.prune();
      expect(result.droppedTraces).toBe(3);
      expect(store.ids()).toEqual(["x402:b3", "x402:b4"]);
      expect(store.rowCount()).toBe(2);
    } finally {
      store.close();
    }
  });

  it("retention never edits a surviving record", () => {
    let clock = T0;
    const store = new SqliteTraceStore({
      path: freshPath(),
      now: () => clock,
      pruneOnAppend: false,
    });
    try {
      store.append(makeDiagnosis({ traceId: "x402:drop" }), new Date(T0).toISOString());
      // A trace written 25 days in, so it outlives the 30-day mark the clock
      // moves to below: the age limit only reaches the older trace.
      clock = T0 + 25 * DAY;
      store.append(makeDiagnosis({ traceId: "x402:keep" }), new Date(clock).toISOString());
      const before = store.attempts("x402:keep")[0];
      clock = T0 + 30 * DAY;
      store.append(makeDiagnosis({ traceId: "x402:fresh" }), new Date(clock).toISOString());
      expect(store.prune().droppedTraces).toBe(1);
      // The surviving attempt is identical to what was written.
      expect(store.attempts("x402:keep")[0]).toEqual(before);
      expect(store.ids()).toEqual(["x402:keep", "x402:fresh"]);
    } finally {
      store.close();
    }
  });
});
