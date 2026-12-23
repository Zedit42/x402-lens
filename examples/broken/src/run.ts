/**
 * The demo: diagnose every scenario and file them in a store.
 *
 * One command, no seed, no network: the fixtures were captured already (see
 * capture.ts), and diagnose() is pure. What this does is what a judge would do
 * by hand — run each broken payment through the engine, print the cause and the
 * condition, and leave the traces in a SQLite file for the explorer.
 *
 * The last scenario is the one that matters: the facilitator said the settlement
 * failed and the ledger says the transaction succeeded. The engine reports
 * `outcome: "ok"` with `facilitatorContradictedLedger: true`, and `retryable`
 * false, so no second payment is made for a debt already paid.
 *
 * Run: `pnpm -C examples/broken demo`
 */

import { mkdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { diagnose } from "@x402-lens/core";
import { SqliteTraceStore } from "@x402-lens/store";

import { exchangeFromFixture, readFixture, SCENARIOS } from "./fixtures.js";

const here = dirname(fileURLToPath(import.meta.url));
const DB_PATH = join(here, "..", "..", "..", "records", "examples-broken.sqlite");

/** Runs every scenario, printing one block each. */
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
      // The ledger side and the reply side can differ: the reconciled scenario
      // is a real testnet transaction with a constructed facilitator reply.
      const reply = fixture.facilitator === null ? "" : "reply: arranged";
      const ledgerSide = fixture.realTestnet ? "ledger: real testnet" : "ledger: arranged";
      process.stdout.write(
        `  source: ${fixture.source} (${ledgerSide}${reply === "" ? "" : `, ${reply}`})\n`,
      );
      if (diagnosis.evidence.facilitatorContradictedLedger) {
        process.stdout.write(
          `  ledger: SUCCESS for ${String(diagnosis.transaction)} while the facilitator said ${String(diagnosis.evidence.facilitatorReason)}\n`,
        );
      }
    }
    // A path relative to the working directory, so the output carries no home
    // directory and reads the same on any machine.
    process.stdout.write(
      `\n${String(store.rowCount())} traces in ${relative(process.cwd(), DB_PATH)}\n`,
    );
  } finally {
    store.close();
  }
}

await main();
