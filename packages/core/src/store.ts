/**
 * The trace store contract.
 *
 * Types only: core performs no I/O, so the interface lives here and the
 * implementations live in `@x402-lens/store`. Both the in-memory and the SQLite
 * store satisfy exactly this interface, and both are held to the same contract
 * test suite (packages/store/test/contract).
 */

import type { Diagnosis } from "./types.js";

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

/**
 * What a trace store must do.
 *
 * Writes are append-only: there is no method that edits or removes a stored
 * attempt. The only thing that ever removes one is the retention rule, which
 * drops a whole trace rather than altering a record.
 */
export interface TraceStore {
  /** Files one diagnosis under its traceId and returns the stored attempt. */
  append(diagnosis: Diagnosis, recordedAt?: string): StoredAttempt;
  /** Every attempt for one traceId, oldest first. Empty when unknown. */
  attempts(traceId: string): StoredAttempt[];
  /** The trace for one traceId, or null when nothing is stored. */
  get(traceId: string): Trace | null;
  /** Trace ids in the order they were first written. */
  ids(): string[];
  /** Releases whatever the store holds open. Safe to call once. */
  close(): void;
}
