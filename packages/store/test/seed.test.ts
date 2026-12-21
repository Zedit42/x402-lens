/**
 * The seed gate, checked against the file's raw bytes.
 *
 * Refusing the write is not enough on its own: a value could still reach the
 * database through an error message, a log line or a partially written page. So
 * this test reads the whole file back as bytes and looks for the seed in it.
 */

import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { SqliteTraceStore } from "../src/index.js";
import { makeDiagnosis } from "./helpers/diagnosis.js";
import { buildSeed } from "./helpers/seed.js";

const dirs: string[] = [];

function freshDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "x402-lens-seed-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("the seed gate on the write path", () => {
  it("refuses a record carrying a seed and names the field, not the value", () => {
    const dir = freshDir();
    const store = new SqliteTraceStore({ path: join(dir, "t.sqlite") });
    const seed = buildSeed(11);
    try {
      const offending = makeDiagnosis({
        traceId: "x402:seed",
        condition: `the payer pasted ${seed} and expected it to work`,
      });
      let message = "";
      try {
        store.append(offending, "2026-12-22T10:00:00.000Z");
      } catch (error) {
        message = (error as Error).message;
      }
      // Refused, with the field named and the value absent.
      expect(message).toMatch(/refused/);
      expect(message).toContain("condition");
      expect(message).not.toContain(seed);
      expect(store.ids()).toEqual([]);
    } finally {
      store.close();
    }
  });

  it("the database file's raw bytes do not contain the seed", () => {
    const dir = freshDir();
    const path = join(dir, "t.sqlite");
    const store = new SqliteTraceStore({ path });
    const seed = buildSeed(13);
    try {
      store.append(makeDiagnosis({ traceId: "x402:clean" }), "2026-12-22T10:00:00.000Z");
      expect(() =>
        store.append(
          makeDiagnosis({ traceId: "x402:seed", condition: `seed ${seed} ` }),
          "2026-12-22T10:00:00.000Z",
        ),
      ).toThrow();
    } finally {
      store.close();
    }
    // Every file in the directory, as bytes. The seed is in none of them.
    const files = readdirSync(dir);
    expect(files).toEqual(["t.sqlite"]);
    const bytes = readFileSync(path);
    expect(bytes.includes(Buffer.from(seed, "utf8"))).toBe(false);
    expect(bytes.includes(Buffer.from(seed.slice(0, 20), "utf8"))).toBe(false);
  });

  it("a seed in a nested evidence field is refused too", () => {
    const store = new SqliteTraceStore({ path: join(freshDir(), "t.sqlite") });
    const seed = buildSeed(17);
    try {
      const offending = makeDiagnosis({ traceId: "x402:nested" });
      offending.evidence.clientExceptionMessage = `bad key ${seed}`;
      expect(() => store.append(offending, "2026-12-22T10:00:00.000Z")).toThrow(/refused/);
      expect(store.ids()).toEqual([]);
    } finally {
      store.close();
    }
  });
});
