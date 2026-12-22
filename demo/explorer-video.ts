/**
 * Records the explorer in a real browser: list view, then the detail view of
 * the trace whose ledger read contradicts the facilitator.
 *
 * Playwright's `recordVideo` captures a real Chromium page. The explorer runs on
 * 127.0.0.1 and is opened read-only, exactly as `pnpm -C packages/explorer
 * start` opens it; nothing here writes to the database or signs anything.
 *
 * Run: `pnpm -C demo explorer-video`
 */

import { mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

import { StoreReader, startExplorer } from "@x402-lens/explorer";
import { SqliteTraceStore } from "@x402-lens/store";
import { diagnose } from "@x402-lens/core";

import { exchangeFromFixture, readFixture } from "../examples/broken/src/fixtures.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, "out", "seg3-explorer");
const DB = join(OUT_DIR, "explorer-demo.sqlite");
const PORT = 4321;

// The explorer's own store, holding the one trace the segment is about: the
// ledger recorded success while the facilitator reported failure. Written by
// the append-only store like any other record, and only so the recording shows
// one payment with one attempt rather than the sequence number the mixed demo
// store would put on it.
mkdirSync(OUT_DIR, { recursive: true });
rmSync(`${DB}-wal`, { force: true });
rmSync(`${DB}-shm`, { force: true });
rmSync(DB, { force: true });
const writer = new SqliteTraceStore({ path: DB });
writer.append(
  await diagnose(exchangeFromFixture(readFixture("ledger-success-facilitator-failed"))),
);
writer.close();

const reader = new StoreReader(DB);
const running = await startExplorer({ reader, port: PORT });

const scratch = mkdtempSync(join(tmpdir(), "x402-lens-explorer-video-"));

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  recordVideo: { dir: scratch, size: { width: 1920, height: 1080 } },
});
const page = await context.newPage();

process.stdout.write(`opening ${running.url}\n`);
await page.goto(running.url, { waitUntil: "load" });
await page.waitForTimeout(3500);

const traceHref = await page.locator('a[href^="/trace/"]').first().getAttribute("href");
if (traceHref === null) {
  throw new Error("no trace row in the list view");
}
process.stdout.write(`opening ${traceHref}\n`);
await page.goto(`${running.url}${traceHref.replace(/^\//u, "")}`, { waitUntil: "load" });
await page.waitForTimeout(4500);

// Scroll to the condition sentence and the contradiction note: the part that
// says the ledger recorded success while the facilitator reported failure.
await page.evaluate(() => {
  // The page context has no DOM lib in this project's tsconfig, so the two
  // globals the scroll needs are spelled out here rather than read as `any`.
  const view = globalThis as unknown as {
    scrollTo: (x: number, y: number) => void;
    document: { body: { scrollHeight: number } };
  };
  view.scrollTo(0, view.document.body.scrollHeight);
});
await page.waitForTimeout(4000);

await context.close();
await browser.close();
await running.close();
reader.close();

const recorded = await page.video()?.path();
if (recorded === undefined) {
  throw new Error("playwright recorded no video");
}
mkdirSync(OUT_DIR, { recursive: true });
const target = join(OUT_DIR, "explorer.webm");
renameSync(recorded, target);
rmSync(scratch, { recursive: true, force: true });
process.stdout.write(`video ${target}\n`);
