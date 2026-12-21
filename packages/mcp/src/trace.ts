/**
 * Grouping settlement attempts into one payment, and holding them in memory.
 *
 * A logical payment can produce more than one settlement attempt:
 * `@x402/core` 2.34.0 retries settle once and the facilitator reconciles
 * against the transaction hash (docs/SDK_NOTES.md §3). All of those attempts
 * must be readable as one payment with an attempt list, so every Diagnosis is
 * filed under a `traceId` that is derived from the payment itself rather than
 * from the attempt.
 *
 * Storage is behind an interface. `TraceStore` is the only thing this module
 * exports that a future SQLite store has to satisfy, so the store can be
 * swapped without touching the tools or the schemas.
 */

import { createHash } from "node:crypto";

import type { Diagnosis } from "@x402-lens/core";

/** One stored attempt, with the order it arrived in. */
export interface StoredAttempt {
  /** Monotonic sequence number, so ordering never depends on a clock. */
  sequence: number;
  /** Wall-clock time the attempt was filed, ISO 8601. */
  recordedAt: string;
  /** The diagnosis produced for the attempt. */
  diagnosis: Diagnosis;
}

/** Every attempt filed under one logical payment. */
export interface Trace {
  traceId: string;
  attempts: StoredAttempt[];
}

/** What a trace store must do. Only this interface changes when storage moves. */
export interface TraceStore {
  /** Files one diagnosis under its traceId and returns the stored attempt. */
  append(diagnosis: Diagnosis, recordedAt?: string): StoredAttempt;
  /** Every attempt for one traceId, oldest first. Empty when unknown. */
  attempts(traceId: string): StoredAttempt[];
  /** The trace for one traceId, or null when nothing is stored. */
  get(traceId: string): Trace | null;
  /** Trace ids in the order they were first written. */
  ids(): string[];
}

/** An in-memory store. Nothing is persisted: this step has no store package. */
export class InMemoryTraceStore implements TraceStore {
  private readonly traces = new Map<string, StoredAttempt[]>();
  private readonly order: string[] = [];
  private sequence = 0;

  append(diagnosis: Diagnosis, recordedAt: string = new Date().toISOString()): StoredAttempt {
    const existing = this.traces.get(diagnosis.traceId);
    this.sequence += 1;
    const stored: StoredAttempt = { sequence: this.sequence, recordedAt, diagnosis };
    if (existing === undefined) {
      this.traces.set(diagnosis.traceId, [stored]);
      this.order.push(diagnosis.traceId);
    } else {
      existing.push(stored);
    }
    return stored;
  }

  attempts(traceId: string): StoredAttempt[] {
    return [...(this.traces.get(traceId) ?? [])].sort((a, b) => a.sequence - b.sequence);
  }

  get(traceId: string): Trace | null {
    const found = this.traces.get(traceId);
    if (found === undefined) {
      return null;
    }
    return { traceId, attempts: this.attempts(traceId) };
  }

  ids(): string[] {
    return [...this.order];
  }
}

/** The facts a traceId is derived from. */
export interface TraceIdentity {
  /** CAIP-2 network id. */
  network: string;
  /** Payer account, when known. */
  payer: string | null;
  /** Payee account. */
  payee: string | null;
  /** Asset contract address. */
  asset: string;
  /** Amount in stroops, integer string. */
  amount: string;
  /**
   * SHA-256 of the signed payload this attempt carried, hex, when known.
   *
   * This is what separates two distinct payments that happen to share network,
   * payer, payee, asset and amount. It is the digest of the payload rather than
   * the payload: the transaction envelope never enters a traceId, a diagnosis
   * or a database row, only its fixed-length hash (BUILD_SPEC.md:192).
   */
  paymentDigest?: string | null;
}

/**
 * SHA-256 of a signed payment transaction, as hex, or null.
 *
 * `@x402/stellar` 2.34.0 puts the signed envelope in
 * `paymentPayload.payload.transaction` (`dist/cjs/exact/client/index.js:328`),
 * and `@x402/core`'s settle retry re-sends that same payload object
 * (`dist/cjs/server/index.js:1967,2116,2127`), so the digest is identical
 * across the attempts of one payment and different between two payments.
 *
 * @param transaction - The `payload.transaction` field, whatever it turned out to be.
 * @returns Hex digest, or null when there is no usable string.
 */
export function paymentDigestOf(transaction: unknown): string | null {
  if (typeof transaction !== "string") {
    return null;
  }
  const trimmed = transaction.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return createHash("sha256").update(trimmed, "utf8").digest("hex");
}

/**
 * Derives the traceId for one logical payment.
 *
 * Deterministic and collision-resistant by construction: the id is the SHA-256
 * of the payment's own fields, so two attempts at the same payment (a settle
 * retry, a second verify of the same payload) hash to the same id with no
 * coordination, and two different payments do not.
 *
 * The five fixed fields are network, payer, payee, asset contract and amount.
 * They alone are not enough: two distinct payments from the same payer to the
 * same payee, in the same asset, for the same amount would collide and look
 * like one payment with two attempts. So the digest of the signed payload is
 * appended when it is available. It is the *payload* digest, not the
 * transaction hash the facilitator returns, because the payload is what a
 * settle retry re-sends unchanged (`@x402/core` 2.34.0
 * `dist/cjs/server/index.js:1967,2116,2127` pass the same `settlePayload`
 * object to both calls), while the submission is re-broadcast and its nonce is
 * random per auth entry (`@stellar/stellar-sdk` `base/auth.js:151-152`) — so a
 * per-attempt nonce cannot be part of the key.
 *
 * Without a payload the id falls back to the five fields, and callers must read
 * `evidence.traceCorrelation: "parameters"` to know the weaker guarantee applies.
 *
 * A random UUID would not do: nothing in it links a retry to its first attempt.
 *
 * @returns `x402:` followed by 32 hex characters of the digest.
 */
export function deriveTraceId(identity: TraceIdentity): string {
  const parts = [
    identity.network,
    identity.payer ?? "",
    identity.payee ?? "",
    identity.asset,
    identity.amount,
  ];
  const payloadDigest = identity.paymentDigest ?? null;
  if (payloadDigest !== null && payloadDigest !== "") {
    parts.push(payloadDigest);
  }
  const canonical = parts.join("\u0000");
  const digest = createHash("sha256").update(canonical, "utf8").digest("hex");
  return `x402:${digest.slice(0, 32)}`;
}
