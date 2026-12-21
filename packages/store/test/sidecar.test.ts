/**
 * What the store leaves on disk.
 *
 * `journal_mode` is set explicitly at open, which means a `-wal` and `-shm`
 * sidecar appear beside the database while it is open. `close()` checkpoints
 * and releases them, so a closed store is one file. Both facts are asserted
 * here rather than assumed: an orphaned sidecar is exactly the kind of thing
 * that is discovered months later.
 */

import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { SqliteTraceStore } from "../src/index.js";
import { makeDiagnosis } from "./helpers/diagnosis.js";

const dirs: string[] = [];

function freshDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "x402-lens-sidecar-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("journal mode and sidecars", () => {
  it("journal_mode is wal, set explicitly at open", () => {
    const store = new SqliteTraceStore({ path: join(freshDir(), "t.sqlite") });
    try {
      expect(store.journalMode()).toBe("wal");
    } finally {
      store.close();
    }
  });

  it("close leaves one file and no -wal or -shm behind", () => {
    const dir = freshDir();
    const path = join(dir, "t.sqlite");
    const store = new SqliteTraceStore({ path });
    store.append(makeDiagnosis({ traceId: "x402:a" }), "2026-12-22T10:00:00.000Z");
    // While it is open, the sidecars exist: that is what WAL means.
    expect(readdirSync(dir).sort()).toEqual(["t.sqlite", "t.sqlite-shm", "t.sqlite-wal"]);

    store.close();
    expect(readdirSync(dir)).toEqual(["t.sqlite"]);
  });

  it("a reopened store reads back what the closed one wrote", () => {
    const dir = freshDir();
    const path = join(dir, "t.sqlite");
    const first = new SqliteTraceStore({ path });
    first.append(makeDiagnosis({ traceId: "x402:r" }), "2026-12-22T10:00:00.000Z");
    first.close();
    expect(readdirSync(dir)).toEqual(["t.sqlite"]);

    const second = new SqliteTraceStore({ path });
    try {
      expect(second.attempts("x402:r")).toHaveLength(1);
    } finally {
      second.close();
    }
    expect(readdirSync(dir)).toEqual(["t.sqlite"]);
  });
});
