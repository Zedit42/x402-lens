/**
 * What the two boxes accept and refuse, before any request leaves the browser.
 *
 * A seed is recognised with the shared CRC16 strkey test — the seeds in these
 * tests are generated here from a crc16, not written down anywhere in the repo.
 */

import { crc16xmodem } from "@x402-lens/core";
import { describe, expect, it } from "vitest";

import { classifyHashInput, classifyHeaderInput } from "../src/input.js";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Builds a checksum-valid secret seed from 32 bytes, so no literal seed lives here. */
function seed(byte: number): string {
  const body = new Uint8Array(33);
  body[0] = 0x90;
  body.fill(byte, 1);
  const crc = crc16xmodem(body);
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
}

const HASH = "8eaa21fb1f8dd0cebeb05bccfdc17ab2a6afdee3093804f54f6771f372530d8c";

describe("classifyHashInput", () => {
  it("accepts a 64-hex hash, in either case, and lower-cases it", () => {
    expect(classifyHashInput(HASH)).toEqual({ kind: "hash", hash: HASH });
    expect(classifyHashInput(HASH.toUpperCase())).toEqual({ kind: "hash", hash: HASH });
    expect(classifyHashInput(`  ${HASH}  `)).toEqual({ kind: "hash", hash: HASH });
  });

  it("refuses a secret seed", () => {
    expect(classifyHashInput(seed(7))).toEqual({ kind: "seed" });
    expect(classifyHashInput(`hash ${seed(9)} trailing`)).toEqual({ kind: "seed" });
  });

  it("refuses a pasted signed payload or envelope by its shape", () => {
    const envelope = "A".repeat(200);
    expect(classifyHashInput(envelope)).toEqual({ kind: "signed_payload" });
  });

  it("reports anything else as a malformed hash rather than cleaning it up", () => {
    expect(classifyHashInput("deadbeef")).toEqual({
      kind: "invalid",
      reason: "a transaction hash is 64 hexadecimal characters",
    });
    expect(classifyHashInput("z".repeat(64)).kind).toBe("invalid");
  });

  it("reports an empty box as empty", () => {
    expect(classifyHashInput("   ")).toEqual({ kind: "empty" });
  });

  it("does not mistake an ordinary S... identifier for a seed", () => {
    // Same length, same alphabet, wrong checksum: not a seed.
    const notASeed = `S${"A".repeat(55)}`;
    expect(classifyHashInput(notASeed).kind).toBe("invalid");
  });
});

describe("classifyHeaderInput", () => {
  it("passes a base64 value through untouched", () => {
    expect(classifyHeaderInput("  eyJzdWNjZXNzIjp0cnVlfQ== ")).toEqual({
      kind: "value",
      value: "eyJzdWNjZXNzIjp0cnVlfQ==",
    });
  });

  it("refuses a seed pasted into the header box too", () => {
    expect(classifyHeaderInput(seed(11))).toEqual({ kind: "seed" });
  });

  it("reports an empty header box as empty", () => {
    expect(classifyHeaderInput("")).toEqual({ kind: "empty" });
  });
});
