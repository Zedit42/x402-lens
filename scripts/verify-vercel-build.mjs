/**
 * What a fresh Vercel import does, done here because there is no deploy token.
 *
 * `vercel build` needs a login, so this script performs the equivalent check:
 * read `vercel.json`, run the install command and the build command it declares
 * from the repository root, and assert the declared output directory exists and
 * holds the page and its bundle. It also asserts the lockfile did not move —
 * a dirty lockfile is the usual reason a fresh import fails, and a check that
 * skips it proves nothing about a real import.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const config = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8"));

/** Runs one command from the repo root, printing its output. */
function run(command, label) {
  process.stdout.write(`\n$ ${command}   # ${label}\n`);
  execFileSync("sh", ["-c", command], { cwd: ROOT, stdio: "inherit" });
}

/** Fails the check with a message. */
function fail(message) {
  process.stderr.write(`\nFAIL ${message}\n`);
  process.exit(1);
}

const lockBefore = readFileSync(join(ROOT, "pnpm-lock.yaml"), "utf8");
run(config.installCommand ?? "pnpm install --frozen-lockfile", "installCommand");
const lockAfter = readFileSync(join(ROOT, "pnpm-lock.yaml"), "utf8");
if (lockBefore !== lockAfter) {
  fail("pnpm-lock.yaml changed during install: a fresh import would have to re-resolve");
}
process.stdout.write("lockfile unchanged by install\n");

run(config.buildCommand, "buildCommand");

const out = join(ROOT, config.outputDirectory);
if (!existsSync(out)) {
  fail(`${config.outputDirectory} does not exist after the build`);
}
const index = join(out, "index.html");
const bundle = join(out, "bundle.js");
for (const file of [index, bundle]) {
  if (!existsSync(file)) {
    fail(`${file} is missing from the output directory`);
  }
}
const html = readFileSync(index, "utf8");
if (!html.includes('<script type="module" src="/bundle.js">')) {
  fail("index.html does not reference the bundle");
}
if (!html.includes('http-equiv="Content-Security-Policy"')) {
  fail("index.html has no CSP meta tag");
}
process.stdout.write(
  `\n${config.outputDirectory}: index.html ${String(statSync(index).size)} bytes, ` +
    `bundle.js ${String(statSync(bundle).size)} bytes\n` +
    "vercel.json: install + build commands reproduce the output directory, lockfile clean\n",
);
