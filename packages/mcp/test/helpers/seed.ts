/**
 * Builds a checksum-valid Stellar secret seed at test time.
 *
 * Constructed rather than pasted, so no literal seed exists in the repository
 * for the commit-time scanner to allowlist: the scanner's own rule is what the
 * seed tests exercise.
 */

import { crc16xmodem } from "@x402-lens/core";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/**
 * @param fill - Byte the 32 seed bytes are filled with, so each call differs.
 * @returns A 56-character `S…` strkey with a valid CRC16.
 */
export function buildSeed(fill: number): string {
  const payload = new Uint8Array(33);
  payload[0] = 0x90;
  payload.fill(fill, 1);
  const crc = crc16xmodem(payload);
  const all = new Uint8Array(35);
  all.set(payload);
  all[33] = crc & 0xff;
  all[34] = (crc >> 8) & 0xff;
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of all) {
    value = ((value << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32[(value << (5 - bits)) & 31];
  }
  return out;
}
