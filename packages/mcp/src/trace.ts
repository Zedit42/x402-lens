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
}

/**
 * Derives the traceId for one logical payment.
 *
 * Deterministic and collision-resistant by construction: the id is the SHA-256
 * of the payment's own fields, so two attempts at the same payment (a settle
 * retry, a second verify of the same payload) hash to the same id with no
 * coordination, and two different payments do not.
 *
 * The fields chosen are the ones the 402 fixes: network, payer, payee, asset
 * contract and amount. Deliberately excluded are the payload, the nonce and the
 * transaction hash — those differ between attempts of the *same* payment, and
 * including any of them would split one payment across several traces.
 *
 * A random UUID would not do: nothing in it links a retry to its first attempt.
 *
 * @returns `x402:` followed by 32 hex characters of the digest.
 */
export function deriveTraceId(identity: TraceIdentity): string {
  const canonical = [
    identity.network,
    identity.payer ?? "",
    identity.payee ?? "",
    identity.asset,
    identity.amount,
  ].join("\u0000");
  const digest = createHash("sha256").update(canonical, "utf8").digest("hex");
  return `x402:${digest.slice(0, 32)}`;
}
