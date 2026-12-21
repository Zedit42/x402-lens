/**
 * Two connections on one file.
 *
 * The explorer reads the store while the MCP server writes to it, so the store
 * sets `busy_timeout` explicitly at open: a connection that finds the write
 * lock taken waits for it instead of failing at once. These tests open two
 * connections in one process, which is enough to exercise the lock behaviour —
 * two *processes* are not covered here and are noted as unmeasured in
 * docs/SDK_NOTES.md §26.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";

import { DEFAULT_BUSY_TIMEOUT_MS, SqliteTraceStore } from "../src/index.js";
import { makeDiagnosis } from "./helpers/diagnosis.js";

const dirs: string[] = [];

function freshPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "x402-lens-concurrency-"));
  dirs.push(dir);
  return join(dir, "traces.sqlite");
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("two connections on one database", () => {
  it("sets busy_timeout explicitly, with a documented default", () => {
    const store = new SqliteTraceStore({ path: freshPath() });
    try {
      expect(store.busyTimeout()).toBe(DEFAULT_BUSY_TIMEOUT_MS);
      expect(DEFAULT_BUSY_TIMEOUT_MS).toBe(5000);
    } finally {
      store.close();
    }
  });

  it("honours a configured busy_timeout", () => {
    const store = new SqliteTraceStore({ path: freshPath(), busyTimeoutMs: 1234 });
    try {
      expect(store.busyTimeout()).toBe(1234);
    } finally {
      store.close();
    }
  });

  it("interleaved writes from two connections both land, in sequence order", () => {
    const path = freshPath();
    const writer = new SqliteTraceStore({ path });
    const other = new SqliteTraceStore({ path });
    try {
      writer.append(makeDiagnosis({ traceId: "x402:a" }), "2026-12-22T10:00:00.000Z");
      other.append(makeDiagnosis({ traceId: "x402:b" }), "2026-12-22T10:00:01.000Z");
      writer.append(makeDiagnosis({ traceId: "x402:a" }), "2026-12-22T10:00:02.000Z");

      // Neither connection lost a row, and the sequence is shared.
      expect(writer.ids()).toEqual(["x402:a", "x402:b"]);
      expect(other.attempts("x402:a").map((a) => a.sequence)).toEqual([1, 3]);
      expect(writer.rowCount()).toBe(3);
    } finally {
      writer.close();
      other.close();
    }
  });

  it("a reader opened while a writer appends sees the committed rows", () => {
    const path = freshPath();
    const writer = new SqliteTraceStore({ path });
    const reader = new SqliteTraceStore({ path });
    try {
      reader.append(makeDiagnosis({ traceId: "x402:seed" }), "2026-12-22T10:00:00.000Z");
      for (let i = 0; i < 25; i += 1) {
        writer.append(
          makeDiagnosis({ traceId: `x402:w${String(i)}` }),
          `2026-12-22T10:00:${String(10 + i)}.000Z`,
        );
        // Each append is its own transaction, so the reader sees it at once.
        expect(reader.attempts(`x402:w${String(i)}`)).toHaveLength(1);
      }
      expect(reader.ids()).toHaveLength(26);
    } finally {
      reader.close();
      writer.close();
    }
  });

  it("a connection blocked by an open write transaction waits, then fails at its timeout", () => {
    const path = freshPath();
    const store = new SqliteTraceStore({ path, busyTimeoutMs: 60 });
    try {
      store.append(makeDiagnosis({ traceId: "x402:hold" }), "2026-12-22T10:00:00.000Z");
      // A second handle holds a write transaction open. busy_timeout is what
      // decides how long the store waits before SQLITE_BUSY surfaces.
      const blocker = new Database(path);
      try {
        blocker.exec("BEGIN IMMEDIATE;");
        const startedAt = Date.now();
        expect(() =>
          store.append(makeDiagnosis({ traceId: "x402:waiter" }), "2026-12-22T10:00:01.000Z"),
        ).toThrow(/locked|busy/iu);
        const waited = Date.now() - startedAt;
        // It really waited rather than failing instantly: the pragma is in force.
        expect(waited).toBeGreaterThanOrEqual(40);
        blocker.exec("ROLLBACK;");
      } finally {
        blocker.close();
      }

      // With the lock released the same store writes without trouble.
      store.append(makeDiagnosis({ traceId: "x402:waiter" }), "2026-12-22T10:00:02.000Z");
      expect(store.attempts("x402:waiter")).toHaveLength(1);
    } finally {
      store.close();
    }
  });
});
