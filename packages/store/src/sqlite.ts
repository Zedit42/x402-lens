/**
 * The SQLite trace store: append-only rows in one table.
 *
 * Append-only means what it says: a stored attempt is never edited. The API has
 * no update and no delete. The only statements in this file that remove rows
 * are the retention passes, and they remove *whole traces* — every attempt of
 * the oldest payments — rather than rewriting any record. Those are two
 * different operations: an edit would change what an attempt said, a retention
 * drop only forgets that a payment was ever seen.
 *
 * Retention runs at the end of every `append()` (BUILD_SPEC.md:195), so a
 * process that nobody supervises cannot grow without bound. It is driven by
 * O(1) counters kept in memory and only touches the aggregate queries when a
 * limit is actually crossed: the age check is a single indexed count, the count
 * and byte checks are a comparison against a running total.
 *
 * Durability: `journal_mode` is set explicitly at open (WAL), `busy_timeout` is
 * set explicitly too so a second connection (the explorer reading while the MCP
 * server writes) waits instead of failing, and `close()` checkpoints and
 * releases so no `-wal`/`-shm` sidecar is left behind. All three are asserted in
 * packages/store/test/sidecar.test.ts and concurrency.test.ts.
 */

import Database from "better-sqlite3";
import type { Database as DatabaseHandle, Statement } from "better-sqlite3";

import type { Diagnosis, StoredAttempt, Trace, TraceStore } from "@x402-lens/core";

import { assertNoSeed } from "./refusal.js";

/** The schema version this build writes. Bumped whenever the shape changes. */
export const SCHEMA_VERSION = 1;

/** How long a statement waits for a write lock before giving up. */
export const DEFAULT_BUSY_TIMEOUT_MS = 5000;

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
  /**
   * Whether `append()` applies retention itself. Default true.
   *
   * Off is for bulk loading and for tests that drive `prune()` by hand; it is
   * not a supported way to run unattended, because the store would then grow
   * without bound.
   */
  pruneOnAppend?: boolean;
  /** Milliseconds to wait for a write lock. Default 5000. */
  busyTimeoutMs?: number;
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
  rowCount: `SELECT COUNT(*) AS n FROM attempts;`,
  // Bytes, not characters: a diagnosis can carry a non-ASCII condition string,
  // and the cap is stated in bytes. JS side uses Buffer.byteLength to match.
  byteCount: `SELECT COALESCE(SUM(LENGTH(CAST(diagnosis AS BLOB))), 0) AS bytes FROM attempts;`,
  traceCount: `SELECT COUNT(DISTINCT trace_id) AS n FROM attempts;`,
  traceExists: `SELECT 1 AS one FROM attempts WHERE trace_id = ? LIMIT 1;`,
  // ---- retention: whole traces, never an edited record -------------------
  // Cheap per-append probe: is anything at all older than the cutoff? Uses
  // attempts_time, so an append with nothing to drop costs one index seek.
  expiredCount: `SELECT COUNT(*) AS n FROM attempts WHERE recorded_at < ?;`,
  expiredTraces: `SELECT trace_id, COUNT(*) AS rows,
      COALESCE(SUM(LENGTH(CAST(diagnosis AS BLOB))), 0) AS bytes
    FROM attempts GROUP BY trace_id HAVING MAX(recorded_at) < ?;`,
  oldestTrace: `SELECT trace_id, COUNT(*) AS rows,
      COALESCE(SUM(LENGTH(CAST(diagnosis AS BLOB))), 0) AS bytes
    FROM attempts GROUP BY trace_id ORDER BY MIN(sequence) ASC LIMIT 1;`,
  traceSummary: `SELECT trace_id, MAX(recorded_at) AS newest,
      COALESCE(SUM(LENGTH(CAST(diagnosis AS BLOB))), 0) AS bytes
    FROM attempts GROUP BY trace_id ORDER BY MIN(sequence) ASC;`,
  dropTrace: `DELETE FROM attempts WHERE trace_id = ?;`,
} as const;

/** A trace's row count and stored size, as retention sees it. */
interface TraceSpan {
  trace_id: string;
  rows: number;
  bytes: number;
}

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
 * and total size; it runs at the end of every append so an unattended process
 * cannot grow without bound (BUILD_SPEC.md:195).
 */
export class SqliteTraceStore implements TraceStore {
  private readonly db: DatabaseHandle;
  private readonly now: () => number;
  private readonly retention: Retention;
  private readonly pruneOnAppend: boolean;
  private readonly busyTimeoutMs: number;
  private readonly insertStatement: Statement;
  private readonly byTraceStatement: Statement;
  private readonly idsStatement: Statement;
  private closed = false;
  /** Running totals, read from the database once and then kept in step. */
  private bytes: number | null = null;
  private traces: number | null = null;

  constructor(options: SqliteStoreOptions) {
    this.db = new Database(options.path);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("synchronous = NORMAL");
    this.busyTimeoutMs = options.busyTimeoutMs ?? DEFAULT_BUSY_TIMEOUT_MS;
    this.db.pragma(`busy_timeout = ${String(this.busyTimeoutMs)}`);
    this.now = options.now ?? (() => Date.now());
    this.retention = { ...DEFAULT_RETENTION, ...(options.retention ?? {}) };
    this.pruneOnAppend = options.pruneOnAppend ?? true;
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

  /** The busy timeout in force, in milliseconds, read back from the database. */
  busyTimeout(): number {
    const rows = this.db.pragma("busy_timeout") as Array<{ timeout: number }>;
    return rows[0]?.timeout ?? 0;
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

  /** Reads the running totals from the database the first time they are needed. */
  private counters(): { bytes: number; traces: number } {
    if (this.bytes === null || this.traces === null) {
      const byteRow = this.db.prepare(SQL.byteCount).get() as { bytes: number };
      const traceRow = this.db.prepare(SQL.traceCount).get() as { n: number };
      this.bytes = byteRow.bytes;
      this.traces = traceRow.n;
    }
    return { bytes: this.bytes, traces: this.traces };
  }

  append(diagnosis: Diagnosis, recordedAt?: string): StoredAttempt {
    // The seed gate runs before anything touches the database, so a record that
    // carries a secret is refused rather than written and deleted.
    assertNoSeed(diagnosis);
    const when = recordedAt ?? new Date(this.now()).toISOString();
    const text = JSON.stringify(diagnosis);
    const { bytes, traces } = this.counters();
    const isNewTrace = this.db.prepare(SQL.traceExists).get(diagnosis.traceId) === undefined;
    this.insertStatement.run(diagnosis.traceId, when, text);
    this.bytes = bytes + Buffer.byteLength(text, "utf8");
    this.traces = traces + (isNewTrace ? 1 : 0);
    // The sequence is read back as SQL's own integer rather than converted from
    // the driver's bigint: no numeric conversion anywhere in this package.
    const row = this.db.prepare(`SELECT last_insert_rowid() AS seq;`).get() as { seq: number };
    if (this.pruneOnAppend) {
      this.enforceRetention();
    }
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
   * Called by `append()` unless that was turned off; `PruneResult` reports what
   * the pass that ran did.
   */
  prune(): PruneResult {
    return this.enforceRetention();
  }

  /**
   * The retention pass itself.
   *
   * Cost per append: one indexed count for the age limit, then two comparisons
   * against the running totals. The aggregate queries only run when a limit is
   * actually crossed, so a healthy store pays neither of them.
   */
  private enforceRetention(): PruneResult {
    const dropped: PruneResult = { droppedTraces: 0, droppedRows: 0 };
    const drop = (span: TraceSpan): void => {
      const result = this.db.prepare(SQL.dropTrace).run(span.trace_id);
      dropped.droppedTraces += 1;
      dropped.droppedRows += result.changes;
      const { bytes, traces } = this.counters();
      this.bytes = Math.max(0, bytes - span.bytes);
      this.traces = Math.max(0, traces - 1);
    };

    // Age: the newest attempt of a trace is its "last seen" time.
    const cutoff = new Date(this.now() - this.retention.maxAgeMs).toISOString();
    const expired = this.db.prepare(SQL.expiredCount).get(cutoff) as { n: number };
    if (expired.n > 0) {
      const spans = this.db.prepare(SQL.expiredTraces).all(cutoff) as TraceSpan[];
      for (const span of spans) {
        drop(span);
      }
    }

    // Size and count: drop the oldest traces until both are under their caps.
    const oldestSpan = this.db.prepare(SQL.oldestTrace);
    for (;;) {
      const { bytes, traces } = this.counters();
      if (bytes <= this.retention.maxBytes && traces <= this.retention.maxTraces) {
        break;
      }
      const span = oldestSpan.get() as TraceSpan | undefined;
      if (span === undefined) {
        break;
      }
      drop(span);
    }

    return dropped;
  }

  /** The number of attempt rows currently stored. */
  rowCount(): number {
    const row = this.db.prepare(SQL.rowCount).get() as { n: number };
    return row.n;
  }

  /** The number of stored bytes of diagnosis text, read back from the database. */
  byteCount(): number {
    const row = this.db.prepare(SQL.byteCount).get() as { bytes: number };
    return row.bytes;
  }

  /** The number of distinct traces currently stored. */
  traceCount(): number {
    const row = this.db.prepare(SQL.traceCount).get() as { n: number };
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
