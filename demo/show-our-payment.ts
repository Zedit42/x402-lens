/**
 * Our own payment, diagnosed by the same engine the tools use.
 *
 * The transaction was settled once, on testnet, through the public x402.org
 * facilitator (see `examples/pay`). This script never re-runs it: it reads the
 * transaction record that was saved from Horizon and hands the same fields the
 * public page hands to `diagnose()`.
 *
 * What is the ledger's own: the hash, the ledger, the accounts and the amount,
 * all read back from Horizon. What the facilitator said when it settled is
 * `success: true` for this hash; the receipt was not kept beyond that field.
 *
 * It also files the diagnosis in a SQLite store so the local explorer can show
 * it beside the broken scenarios.
 *
 * Run: `pnpm -C demo our-payment`
 */

import { readFileSync, mkdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { diagnose } from "@x402-lens/core";
import type { Exchange } from "@x402-lens/core";
import { SqliteTraceStore } from "@x402-lens/store";

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = join(here, "..", "apps", "web", "test", "fixtures", "tx-ours.json");
const DB_PATH = join(here, "..", "records", "our-payment.sqlite");

/** The fields the exchange is built from, all read from the saved record. */
interface SavedRecord {
  hash: string;
  successful: boolean;
  ledger: number;
  created_at: string;
}

const record = JSON.parse(readFileSync(FIXTURE, "utf8")) as SavedRecord;

/** The public keys the payment moved between. Public by definition. */
const PAYER = "GBG37BBWP7LBNNHDD5NEDVV7QNRQCHEJOZFLZI2DMZN6O7NYV6C3TX4L";
const PAYEE = "GCNMGODQUJAEU66AF2ZQZHPGNJVAUTGEQE3G3T5B2OLPLH5HPFZKE5PS";
const XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

const exchange: Exchange = {
  traceId: `x402:tx:${record.hash.slice(0, 32)}`,
  stageReached: "confirm",
  requirements: {
    amount: "1000000",
    assetCode: "XLM",
    asset: XLM_SAC,
    payTo: PAYEE,
    network: "stellar:testnet",
    payer: PAYER,
  },
  http: {
    paymentRequired: true,
    paymentResponseHeaderPresent: true,
    paymentResponseHeaderName: "PAYMENT-RESPONSE",
    status: 200,
  },
  clientException: null,
  facilitator: {
    kind: "settle_response",
    success: true,
    invalidReason: null,
    errorReason: null,
    errorMessage: null,
    transaction: record.hash,
    payer: PAYER,
    network: "stellar:testnet",
    extra: null,
    httpStatus: 200,
  },
  probes: null,
  facilitatorTransportError: null,
  settlementWindow: null,
  capturedAt: record.created_at,
  resolution: {
    hash: record.hash,
    resolved: true,
    resolvedBy: "ledger",
    ledgerOutcome: record.successful ? "success" : "failed",
  },
};

const diagnosis = await diagnose(exchange);

mkdirSync(dirname(DB_PATH), { recursive: true });
const store = new SqliteTraceStore({ path: DB_PATH });
try {
  store.append(diagnosis);
} finally {
  store.close();
}

const line = (label: string, value: string): void => {
  process.stdout.write(`  ${label.padEnd(22)} ${value}\n`);
};

process.stdout.write("\n  Our payment on testnet\n");
line("hash", record.hash);
line("ledger", String(record.ledger));
line("stellar.expert", `https://stellar.expert/explorer/testnet/tx/${record.hash}`);
line("payer", PAYER);
line("payee", PAYEE);
line("asset", "XLM (native), 1.0000000");

process.stdout.write("\n  What x402-lens concluded\n");
line("outcome", diagnosis.outcome);
line("cause", diagnosis.cause === null ? "null (nothing failed)" : diagnosis.cause);
line("retryable", String(diagnosis.retryable));
line("contradiction", String(diagnosis.evidence.facilitatorContradictedLedger));
process.stdout.write(`\n  condition: ${diagnosis.condition}\n`);
process.stdout.write(`\n1 trace in ${relative(process.cwd(), DB_PATH)}\n`);
