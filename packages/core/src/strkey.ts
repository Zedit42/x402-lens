/**
 * Stellar strkey detection, shared by the commit-time scanner and the MCP
 * boundary.
 *
 * A Stellar secret seed is a 56-character strkey beginning with `S` whose
 * base32 body decodes to 32 key bytes plus a CRC16 checksum. Matching on the
 * leading `S` alone would flag ordinary identifiers, so the checksum is
 * verified before anything is called a seed.
 *
 * The value of a candidate is never returned by these helpers: the callers only
 * ever learn *whether* and *where* one appeared, so a seed cannot leak into a
 * log line, an error message, a diagnosis or a trace.
 */

const CRC16_TABLE = (() => {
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

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** CRC16/XMODEM over one buffer, the checksum strkeys carry. */
export function crc16xmodem(bytes: Uint8Array): number {
  let crc = 0;
  for (const byte of bytes) {
    crc = ((crc << 8) ^ CRC16_TABLE[((crc >> 8) ^ byte) & 0xff]!) & 0xffff;
  }
  return crc;
}

/** Base32 decode of a strkey body, or null when it is not base32. */
function base32Decode(input: string): Uint8Array | null {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of input) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) {
      return null;
    }
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Uint8Array.from(out);
}

/**
 * Whether a candidate is a real Stellar secret seed with a valid checksum.
 *
 * @param candidate - One token, no surrounding text.
 * @returns True only for a 56-character `S…` strkey whose CRC16 and version
 * byte both check out.
 */
export function isStellarSecretSeed(candidate: string): boolean {
  if (candidate.length !== 56 || !candidate.startsWith("S")) {
    return false;
  }
  const decoded = base32Decode(candidate);
  if (decoded === null || decoded.length !== 35) {
    return false;
  }
  const payload = decoded.subarray(0, 33);
  const checksum = (decoded[33] ?? 0) | ((decoded[34] ?? 0) << 8);
  return crc16xmodem(payload) === checksum && payload[0] === 0x90;
}

/** Stellar strkey version bytes. A contract id is 0x02 << 3 = 0x10. */
const CONTRACT_VERSION_BYTE = 0x10;

/** A public account (G...) is version byte 6 << 3 = 0x30. */
const ACCOUNT_VERSION_BYTE = 0x30;

/** Base32 encode of raw bytes, no padding, the form strkeys use. */
function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31] ?? "";
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31] ?? "";
  }
  return out;
}

/**
 * Encodes a 32-byte contract id as its canonical `C…` strkey.
 *
 * A Soroban contract address is a 32-byte payload behind version byte 0x02
 * (0x02 << 3 = 0x10) with a little-endian CRC16/XMODEM checksum, base32-encoded
 * without padding — the same construction `StrKey.encodeContract` produces in
 * @stellar/stellar-sdk. A raw XDR `SCAddress` rendered as base64 is NOT a
 * contract address and must never be shown to a user as one: it would name a
 * different asset.
 *
 * @param payload - Exactly 32 bytes.
 * @returns The `C…` strkey.
 * @throws When the payload is not 32 bytes.
 */
export function encodeContractStrkey(payload: Uint8Array): string {
  return strkeyEncode(CONTRACT_VERSION_BYTE, payload);
}

/**
 * Encodes a 32-byte ed25519 public key as its `G…` account strkey.
 *
 * The ledger hands back raw 32-byte keys inside an envelope; a user has to be
 * shown the account address, not the bytes, so the decode goes through this
 * rather than printing a hex string.
 *
 * @param payload - Exactly 32 bytes.
 * @returns The `G…` strkey.
 * @throws When the payload is not 32 bytes.
 */
export function encodeAccountStrkey(payload: Uint8Array): string {
  return strkeyEncode(ACCOUNT_VERSION_BYTE, payload);
}

/** Version byte + 32-byte payload + little-endian CRC16, base32, no padding. */
function strkeyEncode(versionByte: number, payload: Uint8Array): string {
  if (payload.length !== 32) {
    throw new Error(`a strkey payload is 32 bytes, got ${String(payload.length)}`);
  }
  const withVersion = new Uint8Array(33);
  withVersion[0] = versionByte;
  withVersion.set(payload, 1);
  const checksum = crc16xmodem(withVersion);
  const full = new Uint8Array(35);
  full.set(withVersion, 0);
  full[33] = checksum & 0xff;
  full[34] = (checksum >> 8) & 0xff;
  return base32Encode(full);
}

/**
 * Whether a candidate is a well-formed Stellar contract strkey.
 *
 * @param candidate - One token, no surrounding text.
 * @returns True only for a 56-character `C…` strkey whose version byte and
 * CRC16 both check out.
 */
export function isContractStrkey(candidate: string): boolean {
  if (candidate.length !== 56 || !candidate.startsWith("C")) {
    return false;
  }
  const decoded = base32Decode(candidate);
  if (decoded === null || decoded.length !== 35) {
    return false;
  }
  const body = decoded.subarray(0, 33);
  const checksum = (decoded[33] ?? 0) | ((decoded[34] ?? 0) << 8);
  return crc16xmodem(body) === checksum && body[0] === CONTRACT_VERSION_BYTE;
}

/** Every seed-shaped token in a string, as matches, never as values. */
const SEED_CANDIDATE = /\bS[A-Z2-7]{55}\b/g;

/**
 * Whether a string contains at least one valid Stellar secret seed.
 *
 * @param text - Any string that is about to leave the tool.
 * @returns True when a checksum-valid seed appears anywhere in it.
 */
export function containsStellarSecretSeed(text: string): boolean {
  for (const match of text.matchAll(SEED_CANDIDATE)) {
    if (isStellarSecretSeed(match[0])) {
      return true;
    }
  }
  return false;
}

/** Where in a value a secret was found. The value itself is never included. */
export interface SeedFinding {
  /** Dotted path of the offending field, e.g. `payload.transaction`. */
  path: string;
}

/**
 * Walks a value and reports the paths of any field carrying a seed.
 *
 * @param value - Parsed tool input. Objects, arrays and strings are traversed;
 * numbers and booleans cannot hold a seed and are skipped.
 * @param path - Path prefix used for recursion.
 * @returns One finding per offending field, in traversal order. Never the seed.
 */
export function findSeedPaths(value: unknown, path = ""): SeedFinding[] {
  if (typeof value === "string") {
    return containsStellarSecretSeed(value) ? [{ path: path === "" ? "(root)" : path }] : [];
  }
  if (
    typeof value === "number" ||
    typeof value === "boolean" ||
    value === null ||
    value === undefined
  ) {
    return [];
  }
  if (Array.isArray(value)) {
    const findings: SeedFinding[] = [];
    value.forEach((item, index) => {
      findings.push(...findSeedPaths(item, path === "" ? `[${index}]` : `${path}[${index}]`));
    });
    return findings;
  }
  if (typeof value === "object") {
    const findings: SeedFinding[] = [];
    for (const [key, child] of Object.entries(value)) {
      const next = path === "" ? key : `${path}.${key}`;
      findings.push(...findSeedPaths(child, next));
    }
    return findings;
  }
  return [];
}
