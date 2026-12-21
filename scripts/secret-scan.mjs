#!/usr/bin/env node
/**
 * Fails if a Stellar secret seed or a common credential pattern is committed.
 *
 * A Stellar secret seed is a 56-character strkey starting with `S` that decodes
 * to 32 bytes with a valid CRC16. Matching on the leading S alone would flag
 * ordinary identifiers, so the checksum is verified before failing.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

// The seed check lives in the shared strkey module so the commit-time scanner
// and the MCP input boundary test the same rule, rather than two copies of it.
import { isStellarSecretSeed } from "../packages/core/src/strkey.ts";

const ALLOWLIST = new Set([".env.example", "scripts/secret-scan.mjs"]);

const SECRET_PATTERNS = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bsk-[A-Za-z0-9]{32,}\b/,
  /\bghp_[A-Za-z0-9]{36}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
];

const SEED_CANDIDATE = /\bS[A-Z2-7]{55}\b/g;

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
  encoding: "utf8",
})
  .split("\n")
  .filter(Boolean)
  .filter((name) => !ALLOWLIST.has(name));

let failures = 0;

for (const file of files) {
  let source;
  try {
    if (statSync(file).size > 2_000_000) continue;
    source = readFileSync(file, "utf8");
  } catch {
    continue;
  }

  for (const pattern of SECRET_PATTERNS) {
    if (pattern.test(source)) {
      process.stderr.write(`secret-scan: ${file} matches ${String(pattern)}\n`);
      failures++;
    }
  }

  for (const match of source.matchAll(SEED_CANDIDATE)) {
    if (isStellarSecretSeed(match[0])) {
      // Never echo the value itself.
      process.stderr.write(`secret-scan: ${file} contains a valid Stellar secret seed\n`);
      failures++;
    }
  }
}

if (failures > 0) {
  process.stderr.write(`secret-scan: FAILED with ${failures} finding(s)\n`);
  process.exit(1);
}
process.stdout.write(`secret-scan: clean (${files.length} files)\n`);
