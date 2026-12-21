/**
 * The SQLite store against the shared contract, on a temporary file.
 *
 * Every test opens its own database and closes it, so nothing is left behind in
 * the repository or in /tmp.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { SqliteTraceStore } from "../src/index.js";
import { traceStoreContract } from "./contract/trace-store-contract.js";
import { makeDiagnosis } from "./helpers/diagnosis.js";

const dirs: string[] = [];

/** A fresh directory per test, so two tests never share a file. */
function freshPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "x402-lens-store-"));
  dirs.push(dir);
  return join(dir, "traces.sqlite");
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

traceStoreContract("sqlite", () => {
  const store = new SqliteTraceStore({ path: freshPath() });
  return Promise.resolve({ store, done: () => store.close() });
});

describe("SqliteTraceStore — durability", () => {
  it("keeps every trace across a close and reopen", () => {
    const path = freshPath();
    const first = new SqliteTraceStore({ path });
    first.append(makeDiagnosis({ traceId: "x402:a" }), "2026-12-22T10:00:00.000Z");
    first.append(
      makeDiagnosis({ traceId: "x402:a", outcome: "settlement_pending" }),
      "2026-12-22T10:00:01.000Z",
    );
    first.append(makeDiagnosis({ traceId: "x402:b" }), "2026-12-22T10:00:02.000Z");
    first.close();

    const second = new SqliteTraceStore({ path });
    try {
      expect(second.ids()).toEqual(["x402:a", "x402:b"]);
      expect(second.attempts("x402:a").map((a) => a.diagnosis.outcome)).toEqual([
        "failed",
        "settlement_pending",
      ]);
      // The sequence is read back from the file, not restarted.
      expect(second.attempts("x402:b")[0]?.sequence).toBe(3);
    } finally {
      second.close();
    }
  });

  it("records the schema version in user_version", () => {
    const store = new SqliteTraceStore({ path: freshPath() });
    try {
      expect(store.schemaVersion()).toBe(1);
      expect(store.ids()).toEqual([]);
    } finally {
      store.close();
    }
  });
});
