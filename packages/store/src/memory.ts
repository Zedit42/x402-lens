/**
 * The in-memory trace store.
 *
 * Same interface as the SQLite store and held to the same contract tests
 * (packages/store/test/contract). It exists so the engine and the MCP surface
 * can run with no file on disk; nothing is persisted.
 */

import type { Diagnosis, StoredAttempt, Trace, TraceStore } from "@x402-lens/core";

import { assertNoSeed } from "./refusal.js";

/** An in-memory store. Nothing is persisted: a restart loses every attempt. */
export class InMemoryTraceStore implements TraceStore {
  private readonly traces = new Map<string, StoredAttempt[]>();
  private readonly order: string[] = [];
  private sequence = 0;

  append(diagnosis: Diagnosis, recordedAt: string = new Date().toISOString()): StoredAttempt {
    // Same seed gate as the SQLite store: the contract is the store's, not the
    // backend's, so both refuse before anything is written.
    assertNoSeed(diagnosis);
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
    // Copies, not references: an attempt that left the store must not be
    // editable from outside, and the contract asserts that for both backends.
    return [...(this.traces.get(traceId) ?? [])]
      .sort((a, b) => a.sequence - b.sequence)
      .map((attempt) => ({ ...attempt }));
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

  /** Closes nothing: here so both stores answer the same call. */
  close(): void {
    // Nothing to release.
  }
}
