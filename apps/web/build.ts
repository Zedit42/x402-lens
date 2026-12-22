/**
 * Builds the static site into `dist/`: one HTML page and one JS bundle.
 *
 * There is no server and no backend: the page is a static file that calls public
 * Horizon from the browser. What the build does is bundle `src/main.ts` with
 * esbuild, write it next to a copy of the landing page, and add the files a
 * static host expects (`404.html`, `favicon`-less, and a `_headers`-style CSP as
 * a meta tag in the HTML rather than in a host config, so the policy travels
 * with the page).
 *
 * The build also runs the bundle grep the CI job runs: the output may not
 * contain a signing or submitting call, and it may not contain the SDK.
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

import { documentShell } from "./src/render.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const DIST = join(HERE, "dist");

/** What must not appear in the shipped bundle. */
const FORBIDDEN_IN_BUNDLE: readonly string[] = [
  "submitTransaction",
  "sendTransaction",
  "Keypair.fromSecret",
  "simulateTransaction",
  "signAuthEntry",
  "signTransaction",
];

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

await build({
  entryPoints: [join(HERE, "src", "main.ts")],
  outfile: join(DIST, "bundle.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: ["es2022"],
  minify: true,
  sourcemap: false,
  legalComments: "none",
  logLevel: "warning",
  define: { "process.env.NODE_ENV": '"production"' },
});

// One document, built from the same `documentShell` the app renders through, so
// the CSP meta tag is in `<head>` and the bundle is a file next to the page.
writeFileSync(join(DIST, "index.html"), documentShell("x402-lens · public explorer"), "utf8");
writeFileSync(join(DIST, "404.html"), documentShell("x402-lens · public explorer"), "utf8");

const bundle = readFileSync(join(DIST, "bundle.js"), "utf8");
const hits = FORBIDDEN_IN_BUNDLE.filter((needle) => bundle.includes(needle));
if (hits.length > 0) {
  throw new Error(`the bundle must not contain ${hits.join(", ")}`);
}
process.stdout.write(`bundle.js ${String(bundle.length)} bytes, no forbidden symbols\n`);
