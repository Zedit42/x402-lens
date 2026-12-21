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

const ALLOWLIST = new Set([".env.example", "scripts/secret-scan.mjs"]);

const CRC16_XMODEM_TABLE = (() => {
  const table = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    let crc = i << 8;
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
    table[i] = crc;
  }
  return table;
})();

function crc16xmodem(bytes) {
  let crc = 0;
  for (const byte of bytes) {
    crc = ((crc << 8) ^ CRC16_XMODEM_TABLE[((crc >> 8) ^ byte) & 0xff]) & 0xffff;
  }
  return crc;
}

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Decode(input) {
  let bits = 0;
  let value = 0;
  const out = [];
  for (const char of input) {
    const index = BASE32.indexOf(char);
    if (index === -1) return null;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** True only when the candidate is a real strkey seed with a valid checksum. */
function isStellarSecretSeed(candidate) {
  if (candidate.length !== 56 || !candidate.startsWith("S")) return false;
  const decoded = base32Decode(candidate);
  if (!decoded || decoded.length !== 35) return false;
  const payload = decoded.subarray(0, 33);
  const checksum = decoded.readUInt16LE(33);
  return crc16xmodem(payload) === checksum && payload[0] === 0x90;
}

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
