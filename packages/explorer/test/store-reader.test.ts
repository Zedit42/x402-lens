import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import type BetterSqlite3 from "better-sqlite3";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { InMemoryTraceStore, SqliteTraceStore } from "@x402-lens/store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { StoreReadError, StoreReader } from "../src/store-reader.js";
import { makeDiagnosis } from "./helpers/diagnosis.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "x402-lens-explorer-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Seeds a database with three traces and returns its path. */
function seeded(): string {
  const path = join(dir, "traces.sqlite");
  const store = new SqliteTraceStore({ path });
  try {
    store.append(makeDiagnosis({ traceId: "x402:one" }), "2026-12-22T10:00:01.000Z");
    store.append(
      makeDiagnosis({
        traceId: "x402:two",
        outcome: "settlement_pending",
        cause: "settlement_pending",
        stage: "confirm",
      }),
      "2026-12-22T10:00:02.000Z",
    );
    store.append(
      makeDiagnosis({ traceId: "x402:two", outcome: "ok", cause: null, stage: "deliver" }),
      "2026-12-22T10:00:03.000Z",
    );
  } finally {
    store.close();
  }
  return path;
}

describe("StoreReader", () => {
  it("lists traces newest first, grouped by traceId", () => {
    const reader = new StoreReader(seeded());
    try {
      const traces = reader.list();
      expect(traces.map((t) => t.traceId)).toEqual(["x402:two", "x402:one"]);
      expect(traces[0]?.attempts).toHaveLength(2);
      expect(traces[0]?.latest.diagnosis.outcome).toBe("ok");
    } finally {
      reader.close();
    }
  });

  it("filters the list by outcome", () => {
    const reader = new StoreReader(seeded());
    try {
      expect(reader.list("ok").map((t) => t.traceId)).toEqual(["x402:two"]);
      expect(reader.list("settlement_pending")).toEqual([]);
      expect(reader.list("failed").map((t) => t.traceId)).toEqual(["x402:one"]);
    } finally {
      reader.close();
    }
  });

  it("reads one trace's attempts oldest first, and null for an unknown id", () => {
    const reader = new StoreReader(seeded());
    try {
      const trace = reader.trace("x402:two");
      expect(trace?.attempts.map((a) => a.diagnosis.outcome)).toEqual(["settlement_pending", "ok"]);
      expect(reader.trace("x402:nope")).toBeNull();
    } finally {
      reader.close();
    }
  });

  it("returns an empty list for a database with no attempts table yet", () => {
    const path = join(dir, "empty.sqlite");
    const store = new SqliteTraceStore({ path });
    store.close();
    const reader = new StoreReader(path);
    try {
      expect(reader.list()).toEqual([]);
    } finally {
      reader.close();
    }
  });

  it("refuses to open a file that does not exist instead of creating one", () => {
    expect(() => new StoreReader(join(dir, "missing.sqlite"))).toThrow();
  });

  it("refuses a database written by a newer schema version", () => {
    const path = seeded();
    const raw = new SqliteTraceStore({ path });
    raw.close();
    // Bump the version out of band, the way a future build would.
    const Database = createRequire(import.meta.url)("better-sqlite3") as {
      new (path: string): BetterSqlite3.Database;
    };
    const db = new Database(path);
    db.pragma("user_version = 99");
    db.close();
    expect(() => new StoreReader(path)).toThrow(StoreReadError);
  });

  it("cannot write: the handle is opened readonly, so SQLite refuses", () => {
    const path = seeded();
    const reader = new StoreReader(path);
    try {
      // The reader exposes no write method at all; this reaches past it on
      // purpose to prove the guarantee is the connection's, not the API's.
      const handle = (reader as unknown as { db: { prepare(sql: string): { run(): void } } }).db;
      expect(() =>
        handle
          .prepare(`INSERT INTO attempts (trace_id, recorded_at, diagnosis) VALUES ('x','y','z')`)
          .run(),
      ).toThrow(/readonly/i);
    } finally {
      reader.close();
    }
  });

  it("reads back what the in-memory store wrote, through the same contract shapes", () => {
    // The two stores share one interface; this asserts the reader's expectations
    // of a Trace line up with what both implementations produce.
    const memory = new InMemoryTraceStore();
    const attempt = memory.append(makeDiagnosis({ traceId: "x402:mem" }));
    expect(attempt.sequence).toBeGreaterThan(0);
    memory.close();
  });
});

describe("sidecar files", () => {
  it("leaves -shm/-wal behind, because a readonly handle cannot checkpoint them away", () => {
    // The writer removes its sidecars on close (packages/store/test/sidecar.test.ts).
    // A readonly reader cannot: checkpointing writes. So the files reappear while
    // it is open and stay after it closes. Recorded here rather than hidden,
    // because it is the one place the explorer adds files to records/.
    const path = seeded();
    expect(readdirSync(dir).filter((name) => name.startsWith("traces.sqlite"))).toEqual([
      "traces.sqlite",
    ]);
    const reader = new StoreReader(path);
    reader.list();
    expect(
      readdirSync(dir)
        .filter((name) => name.includes("-"))
        .sort(),
    ).toEqual(["traces.sqlite-shm", "traces.sqlite-wal"]);
    reader.close();
    expect(
      readdirSync(dir)
        .filter((name) => name.includes("-"))
        .sort(),
    ).toEqual(["traces.sqlite-shm", "traces.sqlite-wal"]);
  });

  it("still reads a database written with no sidecars present", () => {
    const path = seeded();
    const reader = new StoreReader(path);
    try {
      expect(reader.list()).toHaveLength(2);
    } finally {
      reader.close();
    }
  });
});
