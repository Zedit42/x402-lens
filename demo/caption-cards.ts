/**
 * The on-screen caption cards for the demo video.
 *
 * ffmpeg on this machine has no `drawtext` (no freetype), so the captions are
 * rendered as transparent PNGs by Chromium and composited with `overlay`. The
 * text is the same short English sentence that appears beside each segment, and
 * the build script passes the id back in as the file name.
 *
 * The cards are 1920x108 wide so they cover the bottom of a 1920x1080 frame.
 *
 * Run: `pnpm -C demo captions`
 */

import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "out", "captions");

/** The caption shown with each segment, and how long it is held. */
export const CAPTIONS: ReadonlyArray<{ id: string; text: string }> = [
  { id: "c0", text: "x402-lens: diagnose an x402 payment from the ledger." },
  { id: "c1", text: "Four broken payments, diagnosed from recorded fixtures." },
  { id: "c2a", text: "ARRANGED case: the facilitator said failed, the ledger says SUCCESS." },
  { id: "c2b", text: "retryable: false - a second payment would pay twice." },
  { id: "c2c", text: "Without the ledger read it stays settlement_pending." },
  { id: "c3", text: "Explorer: six stages, retryable written out." },
  { id: "c3b", text: "Public explorer: paste the hash, see the ledger. No backend, no sign." },
  { id: "c6", text: "Our own payment on testnet: the ledger says settled, retryable false." },
  { id: "c4", text: "MCP: x402_diagnose returns structured content." },
];

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1920, height: 108 } });

for (const caption of CAPTIONS) {
  await page.setContent(
    `<!doctype html><meta charset="utf-8"><style>
       html,body{margin:0;background:transparent}
       #c{position:absolute;left:0;bottom:0;width:1920px;height:108px;
          display:flex;align-items:center;justify-content:center;
          background:rgba(17,19,24,.92);color:#f2f2f2;
          font:500 42px/1.2 -apple-system,"Helvetica Neue",Arial,sans-serif;
          letter-spacing:.2px;border-top:1px solid rgba(255,255,255,.14)}
     </style><div id="c">${caption.text.replace(/&/gu, "&amp;").replace(/</gu, "&lt;")}</div>`,
  );
  await page.screenshot({ path: join(OUT, `${caption.id}.png`), omitBackground: true });
  process.stdout.write(`${caption.id}.png  ${caption.text}\n`);
}

await browser.close();
