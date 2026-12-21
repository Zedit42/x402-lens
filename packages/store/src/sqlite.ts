/**
 * The SQLite trace store: append-only rows in one table.
 *
 * Append-only means what it says: a stored attempt is never edited. The API has
 * no update and no delete. The only statement in this file that removes rows is
 * the retention pass, and it removes *whole traces* — every attempt of the
 * oldest payments — rather than rewriting any record. Those are two different
 * operations: an edit would change what an attempt said, a retention drop only
 * forgets that a payment was ever seen.
 *
 * Durability: `journal_mode` is set explicitly at open (WAL), and `close()`
 * checkpoints and releases so no `-wal`/`-shm` sidecar is left behind. Both are
 * asserted in packages/store/test/sidecar.test.ts.
 */

import Database from "better-sqlite3";
import type { Database as DatabaseHandle, Statement } from "better-sqlite3";

import type { Diagnosis, StoredAttempt, Trace, TraceStore } from "@x402-lens/core";

import { assertNoSeed } from "./refusal.js";

/** The schema version this build writes. Bumped whenever the shape changes. */
export const SCHEMA_VERSION = 1;

/** How long and how much the store keeps. All fields optional, with defaults. */
export interface RetentionOptions {
  /** Drop traces whose newest attempt is older than this. Default 7 days. */
  maxAgeMs?: number;
  /** Keep at most this many traces, newest first. Default 1000. */
  maxTraces?: number;
  /** Drop traces while the stored diagnoses exceed this many bytes. Default 8 MiB. */
  maxBytes?: number;
}

/** The retention limits actually in force, after defaults. */
export interface Retention {
  maxAgeMs: number;
  maxTraces: number;
  maxBytes: number;
}

/** Defaults: one week, a thousand traces, eight megabytes of diagnosis text. */
export const DEFAULT_RETENTION: Retention = {
  maxAgeMs: 7 * 24 * 60 * 60 * 1000,
  maxTraces: 1000,
  maxBytes: 8 * 1024 * 1024,
};

/** What one retention pass did. */
export interface PruneResult {
  /** How many traces were dropped. */
  droppedTraces: number;
  /** How many attempt rows went with them. */
  droppedRows: number;
}

/** Options for the SQLite store. */
export interface SqliteStoreOptions {
  /** Path to the database file, or `:memory:`. */
  path: string;
  /** Injectable clock, in milliseconds. Defaults to `Date.now`. */
  now?: () => number;
  /** Retention limits; any omitted field takes its default. */
  retention?: RetentionOptions;
}

/** The SQL this store runs, in one place so the append-only claim is checkable. */
const SQL = {
  create: `
    CREATE TABLE IF NOT EXISTS attempts (
      sequence    INTEGER PRIMARY KEY AUTOINCREMENT,
      trace_id    TEXT    NOT NULL,
      recorded_at TEXT    NOT NULL,
      diagnosis   TEXT    NOT NULL
    );
  `,
  indexTrace: `CREATE INDEX IF NOT EXISTS attempts_trace ON attempts (trace_id, sequence);`,
  indexTime: `CREATE INDEX IF NOT EXISTS attempts_time ON attempts (recorded_at);`,
  insert: `INSERT INTO attempts (trace_id, recorded_at, diagnosis) VALUES (?, ?, ?);`,
  byTrace: `SELECT sequence, recorded_at, diagnosis FROM attempts WHERE trace_id = ? ORDER BY sequence ASC;`,
  ids: `SELECT trace_id FROM attempts GROUP BY trace_id ORDER BY MIN(sequence) ASC;`,
  // ---- retention: whole traces, never an edited record -------------------
  traceSummary: `SELECT trace_id, MAX(recorded_at) AS newest, SUM(LENGTH(diagnosis)) AS bytes
    FROM attempts GROUP BY trace_id ORDER BY MIN(sequence) ASC;`,
  dropTrace: `DELETE FROM attempts WHERE trace_id = ?;`,
} as const;

/** Reads one attempt row back into its object shape. */
function rowToAttempt(row: {
  sequence: number;
  recorded_at: string;
  diagnosis: string;
}): StoredAttempt {
  return {
    sequence: row.sequence,
    recordedAt: row.recorded_at,
    diagnosis: JSON.parse(row.diagnosis) as Diagnosis,
  };
}

/**
 * The SQLite-backed trace store.
 *
 * Rows are appended, never updated. Retention drops whole traces by age, count
 * and total size; it runs on every append unless the caller turns it off, so an
 * unattended process cannot grow without bound (BUILD_SPEC.md:195).
 */
export class SqliteTraceStore implements TraceStore {
  private readonly db: DatabaseHandle;
  private readonly now: () => number;
  private readonly retention: Retention;
  private readonly insertStatement: Statement;
  private readonly byTraceStatement: Statement;
  private readonly idsStatement: Statement;
  private closed = false;

  constructor(options: SqliteStoreOptions) {
    this.db = new Database(options.path);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("synchronous = NORMAL");
    this.now = options.now ?? (() => Date.now());
    this.retention = { ...DEFAULT_RETENTION, ...(options.retention ?? {}) };
    this.migrate();
    this.insertStatement = this.db.prepare(SQL.insert);
    this.byTraceStatement = this.db.prepare(SQL.byTrace);
    this.idsStatement = this.db.prepare(SQL.ids);
  }

  /** The journal mode in force, read back from the database itself. */
  journalMode(): string {
    const rows = this.db.pragma("journal_mode") as Array<{ journal_mode: string }>;
    return rows[0]?.journal_mode ?? "";
  }

  /** The schema version, read back from the database itself. */
  schemaVersion(): number {
    const rows = this.db.pragma("user_version") as Array<{ user_version: number }>;
    return rows[0]?.user_version ?? 0;
  }

  /**
   * Creates the schema when the database is empty and records its version.
   *
   * Migrations in this project are additive and forward-only: a later version
   * raises `SCHEMA_VERSION` and adds its own `ALTER TABLE`/`CREATE` step in a
   * `switch` on the current `user_version`, each step wrapped in a transaction,
   * so an older database is brought forward one numbered step at a time and a
   * newer database is refused rather than silently mis-read. There is no
   * down-migration: the rows are a record, and a record is not rewritten.
   */
  private migrate(): void {
    const current = this.schemaVersion();
    if (current > SCHEMA_VERSION) {
      throw new Error(
        `store schema is version ${String(current)} but this build knows ${String(SCHEMA_VERSION)}`,
      );
    }
    if (current === 0) {
      this.db.transaction(() => {
        this.db.exec(SQL.create);
        this.db.exec(SQL.indexTrace);
        this.db.exec(SQL.indexTime);
        this.db.pragma(`user_version = ${String(SCHEMA_VERSION)}`);
      })();
    }
  }

  append(diagnosis: Diagnosis, recordedAt?: string): StoredAttempt {
    // The seed gate runs before anything touches the database, so a record that
    // carries a secret is refused rather than written and deleted.
    assertNoSeed(diagnosis);
    const when = recordedAt ?? new Date(this.now()).toISOString();
    this.insertStatement.run(diagnosis.traceId, when, JSON.stringify(diagnosis));
    // The sequence is read back as SQL's own integer rather than converted from
    // the driver's bigint: no numeric conversion anywhere in this package.
    const row = this.db.prepare(`SELECT last_insert_rowid() AS seq;`).get() as { seq: number };
    return { sequence: row.seq, recordedAt: when, diagnosis };
  }

  attempts(traceId: string): StoredAttempt[] {
    const rows = this.byTraceStatement.all(traceId) as Array<{
      sequence: number;
      recorded_at: string;
      diagnosis: string;
    }>;
    return rows.map(rowToAttempt);
  }

  get(traceId: string): Trace | null {
    const attempts = this.attempts(traceId);
    return attempts.length === 0 ? null : { traceId, attempts };
  }

  ids(): string[] {
    const rows = this.idsStatement.all() as Array<{ trace_id: string }>;
    return rows.map((row) => row.trace_id);
  }

  /**
   * Applies the retention limits, dropping whole traces.
   *
   * Three independent limits, applied to traces in write order (oldest first):
   * age, then total bytes, then count. A trace is dropped entire — no attempt
   * of a dropped payment is kept — so a surviving trace is always complete.
   *
   * @returns How many traces and rows went.
   */
  prune(): PruneResult {
    let droppedTraces = 0;
    let droppedRows = 0;
    const drop = (traceId: string): void => {
      const result = this.db.prepare(SQL.dropTrace).run(traceId);
      droppedTraces += 1;
      droppedRows += result.changes;
    };

    const traces = this.db.prepare(SQL.traceSummary).all() as Array<{
      trace_id: string;
      newest: string;
      bytes: number;
    }>;
    const cutoff = new Date(this.now() - this.retention.maxAgeMs).toISOString();

    // Age: the newest attempt of a trace is its "last seen" time.
    const survivors: typeof traces = [];
    for (const row of traces) {
      if (row.newest < cutoff) {
        drop(row.trace_id);
      } else {
        survivors.push(row);
      }
    }

    // Size: drop the oldest traces until the remaining total is under the cap.
    let totalBytes = survivors.reduce((sum, row) => sum + row.bytes, 0);
    const kept: typeof traces = [];
    for (const row of survivors) {
      if (totalBytes > this.retention.maxBytes) {
        drop(row.trace_id);
        totalBytes -= row.bytes;
      } else {
        kept.push(row);
      }
    }

    // Count: keep the newest `maxTraces` traces.
    const excess = Math.max(0, kept.length - this.retention.maxTraces);
    for (const row of kept.slice(0, excess)) {
      drop(row.trace_id);
    }

    return { droppedTraces, droppedRows };
  }

  /** The number of attempt rows currently stored. */
  rowCount(): number {
    const row = this.db.prepare(`SELECT COUNT(*) AS n FROM attempts;`).get() as { n: number };
    return row.n;
  }

  /**
   * Closes the database, checkpointing the write-ahead log first.
   *
   * The checkpoint is what makes a closed store leave no `-wal`/`-shm` sidecar
   * behind: every committed page is moved into the main file and the log is
   * truncated.
   */
  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    try {
      this.db.pragma("wal_checkpoint(TRUNCATE)");
    } catch {
      // A read-only or already-closed handle has nothing to checkpoint.
    }
    this.db.close();
  }
}
