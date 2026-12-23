/**
 * Records the public explorer in a real browser: the landing page, a transfer,
 * and the arranged ledger-case receipt against it.
 *
 * The page is the built site from `apps/web/dist`, served on loopback by the
 * page's own `serve.ts` in a child process. Horizon is answered from the
 * recorded fixtures in `apps/web/test/fixtures/` — the same real testnet
 * records the unit and e2e tests read — so the take is deterministic and needs
 * no network. The segment's caption says so.
 *
 * Nothing in this script signs, submits or writes: it opens a static page.
 *
 * Run: `pnpm -C demo web-video`
 */

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const DIST = join(ROOT, "apps", "web", "dist");
const FIXTURES = join(ROOT, "apps", "web", "test", "fixtures");
const OUT_DIR = join(HERE, "out", "seg4-web");
const PORT = 4398;

/** The x402-shaped settlement the arranged ledger-case receipt belongs to. */
const SHAPED = "e1428dc4e464e8dd7197b74e998a2c57745d70b690363824b1eb8fa16ef07cb2";

/** The ordinary SEP-41 transfer, used to show a receipt for the wrong hash. */
const TRANSFER = "8eaa21fb1f8dd0cebeb05bccfdc17ab2a6afdee3093804f54f6771f372530d8c";

/** A receipt that names the other transaction: the page refuses to compare it. */
const WRONG_RECEIPT = Buffer.from(
  JSON.stringify({
    success: false,
    transaction: SHAPED,
    network: "stellar:testnet",
    errorReason: "settle_exact_stellar_transaction_failed",
  }),
  "utf8",
).toString("base64");

if (!existsSync(join(DIST, "index.html"))) {
  throw new Error("run `pnpm -C apps/web build` first: apps/web/dist is missing");
}
mkdirSync(OUT_DIR, { recursive: true });
const scratch = mkdtempSync(join(tmpdir(), "x402-lens-web-video-"));

const server = spawn(
  "node",
  ["--experimental-strip-types", join(ROOT, "apps", "web", "serve.ts")],
  {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT) },
    stdio: ["ignore", "pipe", "inherit"],
  },
);
await new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => {
    reject(new Error("the web server did not start"));
  }, 10_000);
  server.stdout.on("data", (chunk: Buffer) => {
    if (chunk.toString().includes("web explorer on")) {
      clearTimeout(timer);
      resolve();
    }
  });
});

const BASE = `http://127.0.0.1:${String(PORT)}`;
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  recordVideo: { dir: scratch, size: { width: 1920, height: 1080 } },
});
const page = await context.newPage();

// Horizon is answered from the recorded fixture; nothing else leaves the page.
await page.route("**/*", async (route) => {
  const url = route.request().url();
  if (url.startsWith(BASE)) {
    await route.continue();
    return;
  }
  if (url.endsWith(`/transactions/${SHAPED}`)) {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: readFileSync(join(FIXTURES, "tx-x402-shaped.json"), "utf8"),
    });
    return;
  }
  if (url.endsWith(`/transactions/${TRANSFER}`)) {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: readFileSync(join(FIXTURES, "tx-transfer.json"), "utf8"),
    });
    return;
  }
  await route.abort();
});

/** Scrolls the page to a fixed offset; the page context has no DOM lib here. */
async function scrollTo(y: number): Promise<void> {
  await page.evaluate((offset) => {
    const view = globalThis as unknown as { scrollTo: (x: number, y: number) => void };
    view.scrollTo(0, offset);
  }, y);
}

await page.goto(`${BASE}/`, { waitUntil: "load" });
await page.waitForTimeout(2600);

// A SEP-41 transfer: the shape match, then the transfer rows and the pipeline.
await page.goto(`${BASE}/tx/${SHAPED}`, { waitUntil: "load" });
await page.getByText("Looks like an x402 exact payment").first().waitFor({ timeout: 8000 });
await page.waitForTimeout(2200);
await scrollTo(300);
await page.waitForTimeout(2400);

// The arranged ledger-case receipt: the banner first, then the pipeline and the
// condition sentence. The page is 1515px tall at 1080px viewport, so the second
// scroll is to its bottom.
await page.goto(`${BASE}/tx/${SHAPED}?example=header`, { waitUntil: "load" });
await page.getByText("This payment settled. Do not retry.").first().waitFor({ timeout: 8000 });
await page.waitForTimeout(3000);
await scrollTo(435);
await page.waitForTimeout(3000);

// A receipt that names another transaction: the page will not compare it, and
// says so in a sentence of its own instead of raising the banner.
await page.goto(`${BASE}/`, { waitUntil: "load" });
await page.fill("#hash", TRANSFER);
await page.fill("#header", `PAYMENT-RESPONSE: ${WRONG_RECEIPT}`);
await page.click("button.go");
await page
  .getByText("This receipt is for a different transaction")
  .first()
  .waitFor({ timeout: 8000 });
await page.waitForTimeout(3600);

await context.close();
await browser.close();
server.kill();

const recorded = page.video();
if (recorded === null) {
  throw new Error("playwright recorded no video");
}
const source = await recorded.path();
const target = join(OUT_DIR, "web.webm");
renameSync(source, target);
rmSync(scratch, { recursive: true, force: true });
process.stdout.write(`video ${target}\n`);
