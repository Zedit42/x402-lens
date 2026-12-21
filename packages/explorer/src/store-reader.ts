/**
 * Reads the trace store without ever writing to it.
 *
 * The connection is opened with `readonly: true`, which is the guarantee that
 * matters: SQLite itself refuses every write on this handle, so a bug here
 * cannot edit a record that the MCP server filed. This package carries no
 * INSERT, no UPDATE and no DELETE — the store is append-only in the API and
 * this is the reader's half of the same promise.
 *
 * The rows are read with the same schema `@x402-lens/store` writes (one
 * `attempts` table, `user_version` 1) and the JSON column is parsed back into a
 * `Diagnosis`. Selecting the diagnosis text and parsing it means the reader
 * does not need a migration list of its own; if the store's schema version moves
 * past what this reader knows, the read is refused rather than mis-parsed.
 */

import Database from "better-sqlite3";

import type { Diagnosis, Outcome, StoredAttempt, Trace } from "@x402-lens/core";

/** The schema version this reader understands. */
export const READABLE_SCHEMA_VERSION = 1;

/** One attempt row as the SQLite store writes it. */
interface AttemptRow {
  sequence: number;
  trace_id: string;
  recorded_at: string;
  diagnosis: string;
}

/** A trace as the explorer lists it: the newest attempt plus every attempt. */
export interface ListedTrace {
  /** The trace id, which groups every attempt of one payment. */
  traceId: string;
  /** Attempts oldest first. */
  attempts: StoredAttempt[];
  /** The newest attempt, which is what the list row summarises. */
  latest: StoredAttempt;
}

/** Why a read could not be performed. */
export class StoreReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StoreReadError";
  }
}

/**
 * A read-only view of the SQLite trace store.
 *
 * Opened with `readonly: true` and `fileMustExist: true`: a missing file is an
 * error, not a new database created by the reader.
 */
export class StoreReader {
  private readonly db: Database.Database;
  private closed = false;

  constructor(path: string) {
    this.db = new Database(path, { readonly: true, fileMustExist: true });
    const version = this.schemaVersion();
    if (version > READABLE_SCHEMA_VERSION) {
      this.db.close();
      throw new StoreReadError(
        `store schema is version ${String(version)} but this reader knows ${String(READABLE_SCHEMA_VERSION)}`,
      );
    }
  }

  /** The `user_version` the database reports. */
  schemaVersion(): number {
    const rows = this.db.pragma("user_version") as Array<{ user_version: number }>;
    return rows[0]?.user_version ?? 0;
  }

  /** Whether the attempts table exists at all. */
  hasTable(): boolean {
    const row = this.db
      .prepare(`SELECT 1 AS one FROM sqlite_master WHERE type = 'table' AND name = 'attempts';`)
      .get() as { one: number } | undefined;
    return row !== undefined;
  }

  /**
   * Every attempt, newest first, grouped into traces.
   *
   * @param outcome - When given, only traces whose newest attempt has that
   * outcome are returned; that is the filter the list view exposes.
   */
  list(outcome: Outcome | null = null): ListedTrace[] {
    if (!this.hasTable()) {
      return [];
    }
    const rows = this.db
      .prepare(
        `SELECT sequence, trace_id, recorded_at, diagnosis FROM attempts ORDER BY sequence ASC;`,
      )
      .all() as AttemptRow[];

    const byTrace = new Map<string, StoredAttempt[]>();
    for (const row of rows) {
      const attempt: StoredAttempt = {
        sequence: row.sequence,
        recordedAt: row.recorded_at,
        diagnosis: JSON.parse(row.diagnosis) as Diagnosis,
      };
      const bucket = byTrace.get(row.trace_id);
      if (bucket === undefined) {
        byTrace.set(row.trace_id, [attempt]);
      } else {
        bucket.push(attempt);
      }
    }

    const traces: ListedTrace[] = [];
    for (const [traceId, attempts] of byTrace) {
      const latest = attempts[attempts.length - 1];
      if (latest === undefined) {
        continue;
      }
      traces.push({ traceId, attempts, latest });
    }
    // Newest first: the sequence of the newest attempt, descending, so ordering
    // never depends on a clock or on string collation.
    traces.sort((a, b) => b.latest.sequence - a.latest.sequence);
    return outcome === null ? traces : traces.filter((t) => t.latest.diagnosis.outcome === outcome);
  }

  /** Every attempt filed under one traceId, oldest first. */
  trace(traceId: string): Trace | null {
    if (!this.hasTable()) {
      return null;
    }
    const rows = this.db
      .prepare(
        `SELECT sequence, trace_id, recorded_at, diagnosis FROM attempts
          WHERE trace_id = ? ORDER BY sequence ASC;`,
      )
      .all(traceId) as AttemptRow[];
    if (rows.length === 0) {
      return null;
    }
    return {
      traceId,
      attempts: rows.map((row) => ({
        sequence: row.sequence,
        recordedAt: row.recorded_at,
        diagnosis: JSON.parse(row.diagnosis) as Diagnosis,
      })),
    };
  }

  /**
   * Closes the handle. Safe to call more than once.
   *
   * This does NOT remove the `-shm`/`-wal` sidecars: a readonly connection cannot
   * checkpoint, because checkpointing writes. The writer removes its own on close
   * (packages/store/src/sqlite.ts); a reader brings them back while it is open and
   * leaves them behind. packages/explorer/test/store-reader.test.ts records that
   * behaviour rather than pretending otherwise.
   */
  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.db.close();
  }
}
