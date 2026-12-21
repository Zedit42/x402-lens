/**
 * Rendering primitives: escaping, stroop formatting, and stellar.expert links.
 *
 * Everything here is a pure string function over values that came from the
 * store, which is to say over values that may have come from a caller. Nothing
 * in this module converts a stroop amount to a JavaScript number: amounts are
 * integer strings (BUILD_SPEC.md:183) and stay strings from the database to the
 * screen.
 */

/** The number of decimal places a Stellar amount carries. */
const STROOP_DECIMALS = 7;

/** Longest evidence string rendered in full before it is cut short. */
const MAX_EVIDENCE_CHARS = 512;

/** Escapes the five characters that change meaning inside HTML text. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Formats a stroop amount as a decimal string with seven places.
 *
 * String arithmetic only. The fractional part is padded on the left and the
 * integer part is never touched, so an amount above 2^53 keeps every digit:
 * "9007199254740993" renders as "900719925.4740993", which a float would not.
 * A value that is not an integer string is returned unchanged, escaped by the
 * caller, rather than guessed at.
 */
export function formatStroops(stroops: string | null): string {
  if (stroops === null) {
    return "—";
  }
  const negative = stroops.startsWith("-");
  const digits = negative ? stroops.slice(1) : stroops;
  if (!/^[0-9]+$/.test(digits)) {
    return stroops;
  }
  const whole = digits.length > STROOP_DECIMALS ? digits.slice(0, -STROOP_DECIMALS) : "0";
  const fraction = digits.slice(-STROOP_DECIMALS).padStart(STROOP_DECIMALS, "0");
  return `${negative ? "-" : ""}${whole}.${fraction}`;
}

/** Whether a string is a 64-character hex transaction hash. */
export function isHexHash(value: string): boolean {
  return /^[0-9a-f]{64}$/i.test(value);
}

/**
 * Which stellar.expert explorer path a CAIP-2 network maps to.
 *
 * Mirrors the rule `packages/core` uses when it fills `explorerUrl`, so the link
 * this package builds and the link the diagnosis carries are the same link.
 */
export function explorerNetworkPath(network: string | null): "public" | "testnet" {
  if (network === null) {
    return "testnet";
  }
  return network.endsWith("pubnet") || network.includes("public") ? "public" : "testnet";
}

/**
 * The stellar.expert link for a transaction hash, or null.
 *
 * A link is produced only when a hash is present AND is a real 64-character hex
 * hash AND the network is known. Anything else is null: a link to a transaction
 * that does not exist is worse than no link.
 */
export function explorerTxUrl(hash: string | null, network: string | null): string | null {
  if (hash === null || network === null || !isHexHash(hash)) {
    return null;
  }
  return `https://stellar.expert/explorer/${explorerNetworkPath(network)}/tx/${hash}`;
}

/** Cuts an over-long evidence string, marking that it was cut. */
export function clipEvidence(value: string): string {
  return value.length > MAX_EVIDENCE_CHARS
    ? `${value.slice(0, MAX_EVIDENCE_CHARS)}… (truncated, ${String(value.length)} characters)`
    : value;
}
