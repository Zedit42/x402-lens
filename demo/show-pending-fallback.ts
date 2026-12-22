/**
 * The same facilitator reply without the ledger lookup: the gate holds.
 *
 * Nothing here signs or submits; it diagnoses the recorded fixture twice, once
 * with the ledger's answer and once without it.
 *
 * Run: `pnpm -C demo pending-fallback`
 */

import { diagnose } from "@x402-lens/core";
import { exchangeFromFixture, readFixture } from "../examples/broken/src/fixtures.js";

const fixture = readFixture("ledger-success-facilitator-failed");
const exchange = exchangeFromFixture(fixture);

const withLedger = await diagnose(exchange);
const withoutLedger = await diagnose({ ...exchange, resolution: null });

const row = (label: string, a: string, b: string): void => {
  process.stdout.write(`  ${label.padEnd(14)} ${a.padEnd(22)} ${b}\n`);
};

process.stdout.write("\n  ledger looked up?           yes                    no\n");
process.stdout.write(`  ${"-".repeat(56)}\n`);
row("outcome", withLedger.outcome, withoutLedger.outcome);
row("cause", String(withLedger.cause), String(withoutLedger.cause));
row("retryable", String(withLedger.retryable), String(withoutLedger.retryable));
process.stdout.write(
  `\n  Without the lookup the hash is only a claim, so the outcome stays\n` +
    `  settlement_pending and retryable stays false. Nothing is called failed\n` +
    `  and nothing is called retryable while the money may already have moved.\n\n`,
);
