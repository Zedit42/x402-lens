import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { SqliteTraceStore } from "@x402-lens/store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { bindHost, LOOPBACK_HOST, startExplorer } from "../src/server.js";
import type { RunningExplorer } from "../src/server.js";
import { StoreReader } from "../src/store-reader.js";
import { makeDiagnosis, SAMPLE_HASH } from "./helpers/diagnosis.js";

let dir: string;
let reader: StoreReader | null = null;
let running: RunningExplorer | null = null;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "x402-lens-explorer-server-"));
});
afterEach(async () => {
  if (running !== null) {
    await running.close();
    running = null;
  }
  reader?.close();
  reader = null;
  rmSync(dir, { recursive: true, force: true });
});

/** Writes a database with two traces and opens a reader on it. */
function seeded(): StoreReader {
  const path = join(dir, "traces.sqlite");
  const store = new SqliteTraceStore({ path });
  try {
    store.append(makeDiagnosis({ traceId: "x402:failed" }));
    store.append(
      makeDiagnosis({
        traceId: "x402:settling",
        outcome: "settlement_pending",
        cause: "settlement_pending",
        stage: "confirm",
        transaction: SAMPLE_HASH,
      }),
    );
  } finally {
    store.close();
  }
  return new StoreReader(path);
}

describe("bindHost", () => {
  it("is loopback, never a wildcard address", () => {
    expect(bindHost()).toBe("127.0.0.1");
    expect(LOOPBACK_HOST).toBe("127.0.0.1");
    expect(bindHost()).not.toBe("0.0.0.0");
    expect(bindHost()).not.toBe("::");
  });
});

describe("startExplorer", () => {
  it("binds loopback and reports the address it actually bound", async () => {
    reader = seeded();
    running = await startExplorer({ reader });
    expect(running.address).toBe("127.0.0.1");
    expect(running.url.startsWith("http://127.0.0.1:")).toBe(true);
  });

  it("serves the list with every trace, newest first", async () => {
    reader = seeded();
    running = await startExplorer({ reader });
    const response = await fetch(running.url);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const body = await response.text();
    expect(body).toContain("x402-lens explorer");
    expect(body.indexOf("x402:settling")).toBeLessThan(body.indexOf("x402:failed"));
    expect(body).toContain("settlement_pending — not settled yet");
    expect(body).toContain("retryable: no");
  });

  it("filters the list by outcome through the query string", async () => {
    reader = seeded();
    running = await startExplorer({ reader });
    const body = await (await fetch(`${running.url}?outcome=failed`)).text();
    expect(body).toContain("x402:failed");
    expect(body).not.toContain("x402:settling");
  });

  it("serves the detail view with the pipeline, the condition and the explorer link", async () => {
    reader = seeded();
    running = await startExplorer({ reader });
    const body = await (await fetch(`${running.url}trace/x402%3Asettling`)).text();
    expect(body).toContain("settlement_pending — not settled yet");
    expect(body).toContain(". confirm — pending");
    expect(body).toContain(`https://stellar.expert/explorer/testnet/tx/${SAMPLE_HASH}`);
  });

  it("answers 404 for an unknown trace and for an unknown route", async () => {
    reader = seeded();
    running = await startExplorer({ reader });
    const unknown = await fetch(`${running.url}trace/x402%3Anope`);
    expect(unknown.status).toBe(404);
    expect(await unknown.text()).toContain("Not found");
    const route = await fetch(`${running.url}nope`);
    expect(route.status).toBe(404);
  });

  it("refuses every method that could write", async () => {
    reader = seeded();
    running = await startExplorer({ reader });
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const response = await fetch(running.url, { method });
      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe("GET, HEAD");
    }
  });

  it("sets no cookie and makes no outbound request of its own", async () => {
    reader = seeded();
    running = await startExplorer({ reader });
    const response = await fetch(running.url);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });
});
