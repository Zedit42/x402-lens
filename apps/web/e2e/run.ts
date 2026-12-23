/**
 * End-to-end: the built page, in a real browser, for each example.
 *
 * The page is served from `dist/` by the same loopback server `pnpm serve` runs
 * and every Horizon request is answered from the recorded fixtures, so the run
 * needs no network. What it proves that the unit tests cannot is that the
 * shipped document actually loads its bundle under the CSP it ships with — a
 * blocked script fails every example here.
 *
 * Desktop and mobile screenshots are written to `demo/out/e2e/` (gitignored).
 */

import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium, type Page } from "playwright";

const HERE = dirname(fileURLToPath(import.meta.url));
const DIST = join(HERE, "..", "dist");
const FIXTURES = join(HERE, "..", "test", "fixtures");
const SHOTS = join(HERE, "..", "..", "..", "demo", "out", "e2e");

/** The four example hashes, as the page's own example list names them. */
const EXAMPLES = {
  trade: "7eb6ac0c795412c6497f7b334ec72fecdfc500a55e01313fca94694e01cf095d",
  shaped: "e1428dc4e464e8dd7197b74e998a2c57745d70b690363824b1eb8fa16ef07cb2",
  transfer: "8eaa21fb1f8dd0cebeb05bccfdc17ab2a6afdee3093804f54f6771f372530d8c",
  feeBump: "b186caccbd4941c971442337aab30e0264f432862a1c9e1a695e36ffbfba5aef",
  ours: "f50379e33c3a3d25230cf111caa2d3712c017de12f5a667a061760f8b9f99df7",
} as const;

/** Which recorded body answers which hash. */
const BODY_FOR: Record<string, string> = {
  [EXAMPLES.trade]: "tx-not-x402.json",
  [EXAMPLES.shaped]: "tx-x402-shaped.json",
  [EXAMPLES.transfer]: "tx-transfer.json",
  [EXAMPLES.feeBump]: "tx-transfer-fee-bump.json",
  [EXAMPLES.ours]: "tx-ours.json",
};

if (!existsSync(join(DIST, "index.html"))) {
  throw new Error("run `pnpm build` first: apps/web/dist is missing");
}
mkdirSync(SHOTS, { recursive: true });

/** A loopback static server over dist/, the same routing serve.ts does. */
const server = createServer((request, response) => {
  const path = (request.url ?? "/").split("?")[0] ?? "/";
  const file =
    path === "/" || /^\/tx\/[^/]+$/u.test(path)
      ? join(DIST, "index.html")
      : join(DIST, path.replace(/^\/+/u, ""));
  if (!existsSync(file)) {
    response.writeHead(404).end("not found");
    return;
  }
  const isHtml = file.endsWith(".html");
  response.writeHead(200, {
    "content-type": isHtml ? "text/html; charset=utf-8" : "text/javascript; charset=utf-8",
  });
  response.end(readFileSync(file));
});

await new Promise<void>((resolve) => {
  server.listen(0, "127.0.0.1", () => {
    resolve();
  });
});
const address = server.address();
if (address === null || typeof address === "string") {
  throw new Error("no port");
}
const BASE = `http://127.0.0.1:${String(address.port)}`;

/** Fails the run with a message. */
function fail(message: string): never {
  process.stderr.write(`E2E FAIL ${message}\n`);
  process.exitCode = 1;
  throw new Error(message);
}

/** Waits for a text on the page, or fails with what was there instead. */
async function expectText(page: Page, text: string): Promise<void> {
  await page.getByText(text, { exact: false }).first().waitFor({ timeout: 8000 });
}

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
});
const page = await context.newPage();

const consoleErrors: string[] = [];
page.on("pageerror", (error) => {
  consoleErrors.push(error.message);
});

// Every Horizon request is answered locally; anything else is a test bug.
await page.route("**/*", async (route) => {
  const url = route.request().url();
  if (url.startsWith(BASE)) {
    await route.continue();
    return;
  }
  if (!url.startsWith("https://horizon-testnet.stellar.org/transactions/")) {
    fail(`the page requested something unexpected: ${url}`);
  }
  const hash = url.slice(url.lastIndexOf("/") + 1);
  const body = BODY_FOR[hash];
  if (body === undefined) {
    await route.fulfill({ status: 404, body: "{}" });
    return;
  }
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: readFileSync(join(FIXTURES, body), "utf8"),
  });
});

// 1. The landing page: the bundle loads (a blocked script would leave the root
//    empty) and the examples are listed.
await page.goto(`${BASE}/`, { waitUntil: "load" });
await expectText(page, "x402-lens · public explorer");
await expectText(page, "Try an example");
await page.screenshot({ path: join(SHOTS, "desktop-home.png"), fullPage: true });

// 2. The negative example: a `trade` call is not an x402 payment.
await page.getByRole("link", { name: /contract call trade/u }).click();
await expectText(page, "This transaction does not look like an x402 exact payment on Stellar");
await expectText(page, "No pipeline is shown");
await page.screenshot({ path: join(SHOTS, "desktop-not-x402.png"), fullPage: true });

// 3. The x402-shaped transfer: all four conditions, six stages, five of them
//    unobservable.
await page.goto(`${BASE}/`, { waitUntil: "load" });
await page.getByRole("link", { name: /SEP-41 transfer, payer authorized/u }).click();
await expectText(page, "Looks like an x402 exact payment");
await expectText(page, "All four conditions hold");
await expectText(page, "does not confirm an x402 payment was made");
await expectText(page, "not observable from the ledger");
// The page names a native asset and keeps the stroop integer beside it.
await expectText(page, "XLM (native)");
await expectText(page, "1.0000000 XLM");

// A receipt pasted through the form is never called arranged: the page cannot
// know where a pasted value came from, so it does not guess.
const pastedReceipt = Buffer.from(
  JSON.stringify({
    success: false,
    transaction: EXAMPLES.shaped,
    network: "stellar:testnet",
    errorReason: "settle_exact_stellar_transaction_failed",
  }),
  "utf8",
).toString("base64");
await page.goto(`${BASE}/`, { waitUntil: "load" });
await page.fill("#hash", EXAMPLES.shaped);
await page.fill("#header", `PAYMENT-RESPONSE: ${pastedReceipt}`);
await page.click("button.go");
await expectText(page, "This payment settled. Do not retry.");
await expectText(page, "Receipt you supplied");
if ((await page.innerText("body")).includes("arranged")) {
  fail("a header pasted into the form was labelled arranged");
}

// Back to the plain shaped page for the desktop screenshot.
await page.goto(`${BASE}/tx/${EXAMPLES.shaped}`, { waitUntil: "load" });
await expectText(page, "Looks like an x402 exact payment");
await page.screenshot({ path: join(SHOTS, "desktop-shaped.png"), fullPage: true });

// 4. The ledger case: the arranged receipt against the x402-shaped transaction.
await page.goto(`${BASE}/tx/${EXAMPLES.shaped}?example=header`, { waitUntil: "load" });
await expectText(page, "This payment settled. Do not retry.");
// The example receipt is labelled as an example, in the strip above the banner
// and in the receipt's own heading.
await expectText(
  page,
  "Example: the facilitator reply below is arranged. The ledger record is real.",
);
await expectText(page, "Example receipt (arranged)");
if (!(await page.content()).includes("arranged")) {
  fail("the example receipt is not labelled arranged");
}
await expectText(page, "settle_exact_stellar_transaction_failed");
// The native asset is named, and the amount keeps its stroop integer.
await expectText(page, "XLM (native)");
await expectText(page, "1.0000000 XLM");
await expectText(page, "(10000000 stroops)");
await page.screenshot({ path: join(SHOTS, "desktop-settled-banner.png"), fullPage: true });

// 4b. A receipt pasted for one transaction while another is on the page is not
//     compared: a warning replaces it, and no banner appears.
const wrongReceipt = Buffer.from(
  JSON.stringify({
    success: false,
    transaction: EXAMPLES.shaped,
    network: "stellar:testnet",
    errorReason: "settle_exact_stellar_transaction_failed",
  }),
  "utf8",
).toString("base64");
await page.goto(`${BASE}/`, { waitUntil: "load" });
await page.fill("#hash", EXAMPLES.transfer);
await page.fill("#header", `PAYMENT-RESPONSE: ${wrongReceipt}`);
await page.click("button.go");
await expectText(page, "This receipt is for a different transaction");
await expectText(page, "It was not compared.");
if ((await page.innerText("body")).includes("This payment settled")) {
  fail("a receipt for another transaction raised the settlement banner");
}
if ((await page.innerText("body")).includes("Receipt you supplied")) {
  fail("a receipt for another transaction was still shown as this transaction's receipt");
}

// 4c. ?example=header on a hash the arranged receipt does not belong to: the
//     parameter is ignored and the receipt section is not drawn at all.
await page.goto(`${BASE}/tx/${EXAMPLES.transfer}?example=header`, { waitUntil: "load" });
await expectText(page, "transfer, not x402-shaped");
if ((await page.innerText("body")).includes("arranged")) {
  fail("?example=header on another hash still said arranged");
}
if ((await page.innerText("body")).includes("receipt")) {
  fail("?example=header on another hash still drew a receipt section");
}

await page.goto(`${BASE}/`, { waitUntil: "load" });
await page.fill("#hash", EXAMPLES.transfer);
await page.fill("#header", `PAYMENT-RESPONSE: ${wrongReceipt}`);
await page.click("button.go");
await expectText(page, "This receipt is for a different transaction");
await page.screenshot({ path: join(SHOTS, "desktop-receipt-mismatch.png"), fullPage: true });

// 4d. A receipt that names no transaction at all: it is shown, it is not
//     compared, and no banner appears.
const unnamedReceipt = Buffer.from(
  JSON.stringify({ success: false, errorReason: "settle_exact_stellar_transaction_failed" }),
  "utf8",
).toString("base64");
await page.goto(`${BASE}/`, { waitUntil: "load" });
await page.fill("#hash", EXAMPLES.shaped);
await page.fill("#header", `PAYMENT-RESPONSE: ${unnamedReceipt}`);
await page.click("button.go");
await expectText(page, "This receipt names no transaction, so it was not compared.");
await expectText(page, "Receipt you supplied");
if ((await page.innerText("body")).includes("This payment settled")) {
  fail("a receipt that names no transaction raised the settlement banner");
}
await page.screenshot({ path: join(SHOTS, "desktop-receipt-unnamed.png"), fullPage: true });

// 5. A SEP-41 transfer whose payer sent the transaction itself is not
//    x402-shaped: the page shows the facts and refuses the shape.
await page.goto(`${BASE}/`, { waitUntil: "load" });
await page
  .getByRole("link", { name: /SEP-41 transfer, payer sent it/u })
  .first()
  .click();
await expectText(page, "transfer, not x402-shaped");
await expectText(page, "No pipeline is shown: this transfer is not x402-shaped.");
await page.screenshot({ path: join(SHOTS, "desktop-not-shaped.png"), fullPage: true });

// 5b. The fee-bump example: the sponsor is the fee payer, and the shape still
//     fails because the payer is the inner source.
await page.goto(`${BASE}/`, { waitUntil: "load" });
await page.getByRole("link", { name: /SEP-41 transfer, fee bump, payer sent it/u }).click();
await expectText(page, "fee bump (the fee was paid by a sponsor)");
await expectText(page, "transfer, not x402-shaped");

// 5c. Our own payment: the only example this repository made. The page names it
//     as ours and reports the four conditions, because the facilitator sourced
//     the settlement and the payer only authorized the transfer.
await page.goto(`${BASE}/`, { waitUntil: "load" });
await expectText(page, "ours, a real x402 payment");
await page.getByRole("link", { name: /XLM transfer we paid ourselves/u }).click();
await expectText(page, "Looks like an x402 exact payment");
await expectText(page, "All four conditions hold");
await expectText(page, "0.1000000 XLM");
await expectText(page, "fee bump (the fee was paid by a sponsor)");
await page.screenshot({ path: join(SHOTS, "desktop-ours.png"), fullPage: true });

// 6. Pasted input: a seed is refused with no request, and nothing echoes it back.
const seed = await page.evaluate(() => {
  // Built in the page from a CRC16 the same way the unit tests do; no literal
  // seed lives in this repository.
  const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const body = new Uint8Array(33);
  body[0] = 0x90;
  body.fill(5, 1);
  let crc = 0;
  for (const b of body) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  const full = new Uint8Array(35);
  full.set(body, 0);
  full[33] = crc & 0xff;
  full[34] = (crc >> 8) & 0xff;
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of full) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31] ?? "";
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32[(value << (5 - bits)) & 31] ?? "";
  }
  return out;
});
await page.goto(`${BASE}/`, { waitUntil: "load" });
await page.fill("#hash", seed);
await page.click("button.go");
await expectText(page, "Refused");
await expectText(page, "never accepts one");
if ((await page.content()).includes(seed)) {
  fail("the seed was echoed back into the page");
}

// 7. Mobile: the same transaction at a phone width.
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${BASE}/tx/${EXAMPLES.shaped}?example=header`, { waitUntil: "load" });
await expectText(page, "This payment settled. Do not retry.");
await page.screenshot({ path: join(SHOTS, "mobile-settled-banner.png"), fullPage: true });
// The transfer table at a phone width: the label column stays short and the
// explanation sits under its value.
await page.goto(`${BASE}/tx/${EXAMPLES.shaped}`, { waitUntil: "load" });
await expectText(page, "XLM (native)");
await page.screenshot({ path: join(SHOTS, "mobile-shaped.png"), fullPage: true });

if (consoleErrors.length > 0) {
  fail(`page errors: ${consoleErrors.join(" | ")}`);
}

await browser.close();
server.close();
process.stdout.write(
  `e2e ok: 15 checks, screenshots in demo/out/e2e/\n` +
    "  desktop-home.png desktop-not-x402.png desktop-shaped.png desktop-settled-banner.png\n" +
    "  desktop-receipt-mismatch.png desktop-receipt-unnamed.png desktop-not-shaped.png\n" +
    "  desktop-ours.png mobile-settled-banner.png mobile-shaped.png\n",
);
