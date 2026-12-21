/**
 * The recorded RPC replies, read from disk.
 *
 * Captured once from soroban-testnet.stellar.org on 2026-12-21 (ledger 6370126
 * and 6370129) and committed as JSON, so the mock tests run offline and never
 * depend on the testnet being up. Amounts in the files are integer strings:
 * every `bigint` was stringified on the way out.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** Reads one fixture file as parsed JSON. */
export function fixture(name: string): unknown {
  return JSON.parse(readFileSync(join(here, `${name}.json`), "utf8"));
}

/** The JSON-RPC `result` of a fixture. */
export function fixtureResult(name: string): unknown {
  const parsed = fixture(name) as { response: { result: unknown } };
  return parsed.response.result;
}

/** A JSON-RPC envelope, the way the transport expects to receive it. */
export function fixtureEnvelope(name: string): unknown {
  return fixture(name);
}
