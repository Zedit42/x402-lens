/**
 * One command that re-records the whole demo video.
 *
 * It renders the caption cards, records the four terminal segments with `vhs`
 * from the tape files in `demo/tapes/`, records the local explorer and the public
 * web explorer in a real browser with Playwright, and composites the result into
 * `demo/out/x402-lens-demo.mp4`.
 *
 * Run: `pnpm -C demo record` (from the repository root).
 */

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");

/** The terminal segments, in the order the video plays them. */
const TAPES = [
  "00-title.tape",
  "01-scenarios.tape",
  "02-ledger-case.tape",
  "04-mcp.tape",
  "05-our-payment.tape",
];

/** Runs one step from the repository root, refusing to continue on failure. */
function run(command: string, args: readonly string[]): void {
  process.stdout.write(`\n$ ${command} ${args.join(" ")}\n`);
  execFileSync(command, [...args], { cwd: ROOT, stdio: "inherit" });
}

/** `vhs` is the only requirement that is not installed by `pnpm install`. */
function requireVhs(): void {
  try {
    execFileSync("vhs", ["--version"], { stdio: "ignore" });
  } catch {
    throw new Error(
      "vhs is not installed: `brew install vhs` (the terminal segments are recorded with it).",
    );
  }
}

requireVhs();

run("pnpm", ["-s", "-C", "demo", "captions"]);

for (const tape of TAPES) {
  const path = join("demo", "tapes", tape);
  if (!existsSync(join(ROOT, path))) {
    throw new Error(`missing tape: ${path}`);
  }
  run("vhs", [path]);
}

run("pnpm", ["-s", "-C", "demo", "explorer-video"]);
run("pnpm", ["-s", "--filter", "@x402-lens/web", "build"]);
run("pnpm", ["-s", "-C", "demo", "web-video"]);
run("pnpm", ["-s", "-C", "demo", "build"]);

process.stdout.write("\nthe demo video is up to date\n");
