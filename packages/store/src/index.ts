/**
 * `@x402-lens/store` public surface.
 *
 * Two implementations of one interface: `SqliteTraceStore` persists to a file,
 * `InMemoryTraceStore` does not. Both pass the same contract tests, so a caller
 * can swap them without the tools or the schemas noticing.
 */

export {
  SqliteTraceStore,
  DEFAULT_RETENTION,
  DEFAULT_BUSY_TIMEOUT_MS,
  SCHEMA_VERSION,
} from "./sqlite.js";
export type { PruneResult, Retention, RetentionOptions, SqliteStoreOptions } from "./sqlite.js";
export { InMemoryTraceStore } from "./memory.js";
export { SeedRefusalError, assertNoSeed } from "./refusal.js";
export type { StoredAttempt, Trace, TraceStore } from "@x402-lens/core";
