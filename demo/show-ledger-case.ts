/**
 * The centrepiece of the demo: the facilitator said the settlement failed and
 * the ledger says the transaction succeeded.
 *
 * Read-only: this reads the recorded fixture and one fixture-supplied ledger
 * resolution. It signs nothing, submits nothing, and reads no key.
 *
 * Run: `pnpm -C examples/broken exec tsx ../../demo/show-ledger-case.ts`
 */

import { diagnose } from "@x402-lens/core";
import { exchangeFromFixture, readFixture } from "../examples/broken/src/fixtures.js";

const fixture = readFixture("ledger-success-facilitator-failed");
const d = await diagnose(exchangeFromFixture(fixture));

const line = (label: string, value: string): void => {
  process.stdout.write(`  ${label.padEnd(22)} ${value}\n`);
};

process.stdout.write("\n  What the facilitator said\n");
line("errorReason", String(d.evidence.facilitatorReason));
line("transaction", String(d.transaction));

process.stdout.write("\n  What the ledger says\n");
line("resolvedBy", d.settlement.resolvedBy);
line("ledgerOutcome", String(d.settlement.ledgerOutcome));

process.stdout.write("\n  What x402-lens concluded\n");
line("outcome", d.outcome);
line("cause", d.cause === null ? "null (nothing failed)" : d.cause);
line("retryable", String(d.retryable));
line("contradiction", String(d.evidence.facilitatorContradictedLedger));
process.stdout.write(`\n  condition: ${d.condition}\n\n`);
