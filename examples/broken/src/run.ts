/**
 * The demo: diagnose all three scenarios and file them in a store.
 *
 * One command, no seed, no network: the fixtures were captured already (see
 * capture.ts), and diagnose() is pure. What this does is what a judge would do
 * by hand — run the three broken payments through the engine, print the cause
 * and the condition, and leave the traces in a SQLite file for the explorer.
 *
 * Run: `pnpm -C examples/broken demo`
 */

import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { diagnose } from "@x402-lens/core";
import { SqliteTraceStore } from "@x402-lens/store";

import { exchangeFromFixture, readFixture, SCENARIOS } from "./fixtures.js";

const here = dirname(fileURLToPath(import.meta.url));
const DB_PATH = join(here, "..", "..", "..", "records", "examples-broken.sqlite");

/** Runs the three scenarios, printing one line each. */
async function main(): Promise<void> {
  mkdirSync(dirname(DB_PATH), { recursive: true });
  const store = new SqliteTraceStore({ path: DB_PATH });
  try {
    for (const scenario of SCENARIOS) {
      const fixture = readFixture(scenario);
      const diagnosis = await diagnose(exchangeFromFixture(fixture));
      store.append(diagnosis);
      process.stdout.write(
        `${scenario.padEnd(22)} outcome=${diagnosis.outcome} cause=${String(diagnosis.cause)} retryable=${String(diagnosis.retryable)}\n`,
      );
      process.stdout.write(`  condition: ${diagnosis.condition}\n`);
      process.stdout.write(
        `  source: ${fixture.source}${fixture.realTestnet ? " (real testnet)" : " (arranged)"}\n`,
      );
    }
    process.stdout.write(`\n${String(store.rowCount())} traces in ${DB_PATH}\n`);
  } finally {
    store.close();
  }
}

await main();
