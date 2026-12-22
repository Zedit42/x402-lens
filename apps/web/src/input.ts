/**
 * What the two boxes on the page accept, and what they refuse.
 *
 * The page takes a transaction hash and, optionally, a PAYMENT-RESPONSE header
 * value. Everything else is refused before a single request leaves the browser,
 * and the refusal says why:
 *
 *  - a secret seed is never accepted, and no network call is made for it;
 *  - a signed payment payload or a raw envelope is never accepted either — a
 *    signed payload IS a payment authorization, and this page has no business
 *    holding one;
 *  - a value that is neither a 64-character hash nor a seed is reported as an
 *    invalid hash rather than being "cleaned up" into one.
 *
 * Nothing here is clever on purpose. A validator that guesses is how a page
 * ends up signing or sending something its author did not intend.
 */

import { containsStellarSecretSeed, isStellarSecretSeed } from "@x402-lens/core";

/** A 64-character hex transaction hash. */
const HASH = /^[0-9a-f]{64}$/i;

/** Text that looks like an XDR envelope: base64 with the length of one. */
const BASE64_LIKE = /^[A-Za-z0-9+/=]{80,}$/;

/** What the transaction box turned out to hold. */
export type HashInput =
  | { kind: "hash"; hash: string }
  | { kind: "seed" }
  | { kind: "signed_payload" }
  | { kind: "empty" }
  | { kind: "invalid"; reason: string };

/**
 * Classifies the transaction box.
 *
 * @param raw - Exactly what the user pasted, untrimmed.
 * @returns Which of the five cases it is. A seed is checked with the shared
 * CRC16 strkey test, so an ordinary `S…` identifier is not mistaken for one.
 */
export function classifyHashInput(raw: string): HashInput {
  const value = raw.trim();
  if (value.length === 0) {
    return { kind: "empty" };
  }
  if (isStellarSecretSeed(value) || containsStellarSecretSeed(value)) {
    return { kind: "seed" };
  }
  if (HASH.test(value)) {
    return { kind: "hash", hash: value.toLowerCase() };
  }
  // A long base64 blob is how a signed envelope is pasted in practice. Refusing
  // it by shape keeps the refusal honest even when it is not a valid envelope.
  if (BASE64_LIKE.test(value)) {
    return { kind: "signed_payload" };
  }
  return {
    kind: "invalid",
    reason: "a transaction hash is 64 hexadecimal characters",
  };
}

/** The sentence the page shows for a refusal that is not a malformed hash. */
export const SEED_REFUSAL =
  "That is a secret seed. This page never accepts one: no request was made, and the value was not stored, sent or logged.";
export const SIGNED_PAYLOAD_REFUSAL =
  "Signed payloads are payment authorizations. This tool never accepts them.";

/** What the optional header box turned out to hold. */
export type HeaderInput = { kind: "empty" } | { kind: "value"; value: string } | { kind: "seed" };

/**
 * Classifies the header box.
 *
 * A header value is passed through untouched when it is not a seed: the decode
 * and its failure modes belong to `readPaymentResponseHeader` in core, which
 * reports "present but unreadable" distinctly from "absent".
 */
export function classifyHeaderInput(raw: string): HeaderInput {
  const value = raw.trim();
  if (value.length === 0) {
    return { kind: "empty" };
  }
  if (containsStellarSecretSeed(value)) {
    return { kind: "seed" };
  }
  return { kind: "value", value };
}
