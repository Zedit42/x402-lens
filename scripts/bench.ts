/**
 * The measurements quoted in the README.
 *
 * Everything here is read-only: `diagnose()`, the probe layer against the public
 * testnet, the explorer's renderers and the append-only store. Nothing signs,
 * nothing submits, no key is loaded and no environment variable holding a seed
 * is read.
 *
 * Run: `pnpm bench` (needs network for the probe numbers; the rest is local).
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Diagnosis, Exchange } from "@x402-lens/core";
import { diagnose } from "@x402-lens/core";
import { LedgerReader, runProbes } from "@x402-lens/probes";
import { SqliteTraceStore } from "@x402-lens/store";
import { renderList, renderTrace } from "@x402-lens/explorer";
import { StoreReader } from "@x402-lens/explorer";

const PAYER = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
const PAYEE = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const ASSET = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
/** An account that holds no trustline for that asset, on testnet. */
const NO_TRUSTLINE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? NaN;
}

function summarise(label: string, samples: number[], unit = "ms"): void {
  const sorted = [...samples].sort((a, b) => a - b);
  const median = percentile(sorted, 50);
  const p95 = percentile(sorted, 95);
  const min = sorted[0] ?? NaN;
  const max = sorted[sorted.length - 1] ?? NaN;
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  process.stdout.write(
    `${label}: n=${String(samples.length)} median=${median.toFixed(2)}${unit} p95=${p95.toFixed(2)}${unit} ` +
      `min=${min.toFixed(2)}${unit} max=${max.toFixed(2)}${unit} mean=${mean.toFixed(2)}${unit}\n`,
  );
}

/** A settled reply with no hash: the happy path, which must call no probe. */
function happyExchange(): Exchange {
  return {
    traceId: "bench-happy",
    stageReached: "deliver",
    requirements: {
      amount: "1000000",
      assetCode: "USDC",
      asset: ASSET,
      payTo: PAYEE,
      network: "stellar:testnet",
      payer: PAYER,
    },
    http: {
      paymentRequired: true,
      paymentResponseHeaderName: "PAYMENT-RESPONSE",
      paymentResponseHeaderPresent: true,
      status: 200,
    },
    clientException: null,
    facilitator: {
      kind: "settle_response",
      success: true,
      invalidReason: null,
      errorReason: null,
      errorMessage: null,
      transaction: "",
      payer: PAYER,
      network: "stellar:testnet",
      extra: null,
      httpStatus: 200,
    },
    probes: null,
    facilitatorTransportError: null,
    settlementWindow: null,
    capturedAt: "2026-12-22T10:00:00.000Z",
    probeResults: null,
    resolution: null,
  };
}

/** A simulation failure with no probe result: the path that needs the ledger. */
function failingExchange(reader: LedgerReader | null): Exchange {
  return {
    traceId: "bench-failing",
    stageReached: "verify",
    requirements: {
      amount: "1000000",
      assetCode: "USDC",
      asset: ASSET,
      payTo: PAYEE,
      network: "stellar:testnet",
      payer: NO_TRUSTLINE,
    },
    http: {
      paymentRequired: true,
      paymentResponseHeaderName: null,
      paymentResponseHeaderPresent: false,
      status: 402,
    },
    clientException: null,
    facilitator: {
      kind: "verify_response",
      success: false,
      invalidReason: "invalid_exact_stellar_payload_simulation_failed",
      errorReason: null,
      errorMessage: "simulation failed",
      transaction: null,
      payer: NO_TRUSTLINE,
      network: "stellar:testnet",
      extra: null,
      httpStatus: 200,
    },
    probes: reader,
    facilitatorTransportError: null,
    settlementWindow: null,
    capturedAt: "2026-12-22T10:00:00.000Z",
    probeResults: null,
    resolution: null,
  };
}

async function benchHappyPath(): Promise<void> {
  const input = happyExchange();
  // Warm the JIT, then measure. One call is well under the timer's useful
  // resolution, so a batch of a thousand is timed once and divided — the
  // per-call number is then the batch's mean, and the median/p95 come from
  // batches of 20 rather than from single calls whose clock reading is noise.
  for (let i = 0; i < 100; i += 1) {
    await diagnose(input);
  }
  const batches: number[] = [];
  const BATCH = 2000;
  for (let b = 0; b < 50; b += 1) {
    const startedAt = process.hrtime.bigint();
    for (let i = 0; i < BATCH; i += 1) {
      await diagnose(input);
    }
    const elapsedNs = Number(process.hrtime.bigint() - startedAt);
    batches.push(elapsedNs / BATCH / 1000);
  }
  summarise("A1 diagnose() happy path, 50 batches of 2000 calls, per call", batches, "us");

  let probesCalled = 0;
  const probeSpy = {
    readAccount: () => {
      probesCalled += 1;
      return Promise.reject(new Error("happy path must not probe"));
    },
    readTransaction: () => {
      probesCalled += 1;
      return Promise.reject(new Error("happy path must not probe"));
    },
  };
  const withSpy: Exchange = { ...input, probes: probeSpy };
  for (let i = 0; i < 100; i += 1) {
    await diagnose(withSpy);
  }
  process.stdout.write(
    `A1 probe calls during 100 happy-path diagnoses with a spy installed: ${String(probesCalled)}\n`,
  );
}

async function benchWarmProbes(): Promise<void> {
  const reader = new LedgerReader({ url: "", timeoutMs: 3000, cacheTtlMs: 60_000 });

  // Cold: a fresh reader each time, so the account is really read over the wire.
  const cold: number[] = [];
  for (let i = 0; i < 12; i += 1) {
    const fresh = new LedgerReader({ url: "", timeoutMs: 3000 });
    const startedAt = performance.now();
    await fresh.readAccount({
      account: NO_TRUSTLINE,
      asset: { code: "USDC", issuer: ASSET },
      network: "stellar:testnet",
    });
    cold.push(performance.now() - startedAt);
  }
  summarise("A2 probe readAccount, COLD (12 fresh readers)", cold);

  // Cold through the engine: a fresh reader per call, so the wire is really hit.
  const coldDiagnose: number[] = [];
  for (let i = 0; i < 12; i += 1) {
    const fresh = new LedgerReader({ url: "", timeoutMs: 3000 });
    const startedAt = performance.now();
    await diagnose(failingExchange(fresh));
    coldDiagnose.push(performance.now() - startedAt);
  }
  summarise("A2 diagnose() with probes, COLD cache (12 fresh readers)", coldDiagnose);

  // Warm: the same reader, cache hot inside its TTL, through diagnose() so the
  // number covers the engine as well.
  await diagnose(failingExchange(reader));
  const warm: number[] = [];
  for (let i = 0; i < 100; i += 1) {
    const startedAt = performance.now();
    await diagnose(failingExchange(reader));
    warm.push(performance.now() - startedAt);
  }
  summarise("A2 diagnose() with probes, WARM cache (100 iterations)", warm);

  // What the probe layer itself costs with an empty cache but no network wait is
  // not measured here: the cold samples are that number.
  const runs = await runProbes(reader, {
    payer: NO_TRUSTLINE,
    payee: PAYEE,
    asset: { code: "USDC", issuer: ASSET },
    network: "stellar:testnet",
  });
  process.stdout.write(
    `A2 probe result (cached reader): trustlineExists=${String(runs.results.payer?.trustlineExists)} indeterminate=${String(runs.indeterminate.length)}\n`,
  );
}

async function benchStore(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "x402-bench-store-"));
  const path = join(dir, "bench.sqlite");
  const store = new SqliteTraceStore({ path });
  const diagnosis = await diagnose(happyExchange());
  const startedAt = performance.now();
  for (let i = 0; i < 1000; i += 1) {
    store.append({ ...diagnosis, traceId: `bench-${String(i)}` }, new Date().toISOString());
  }
  const elapsed = performance.now() - startedAt;
  process.stdout.write(
    `A4 store: 1000 appends with retention on every append = ${elapsed.toFixed(1)}ms total, ` +
      `${(elapsed / 1000).toFixed(3)}ms per append\n`,
  );
  process.stdout.write(
    `A4 store after 1000 appends: traces=${String(store.traceCount())} rows=${String(store.rowCount())} ` +
      `bytes=${String(store.byteCount())} journal=${store.journalMode()} busyTimeout=${String(store.busyTimeout())}\n`,
  );
  store.close();
  rmSync(dir, { recursive: true, force: true });
}

async function benchExplorer(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "x402-bench-explorer-"));
  const path = join(dir, "bench.sqlite");
  const store = new SqliteTraceStore({ path, retention: { maxTraces: 5000 } });
  const diagnosis: Diagnosis = await diagnose(happyExchange());
  for (let i = 0; i < 1200; i += 1) {
    store.append({ ...diagnosis, traceId: `trace-${String(i)}` }, new Date().toISOString());
  }
  store.close();

  const reader = new StoreReader(path);
  const listSamples: number[] = [];
  let traces: ReturnType<StoreReader["list"]> = [];
  for (let i = 0; i < 30; i += 1) {
    const startedAt = performance.now();
    traces = reader.list(null);
    listSamples.push(performance.now() - startedAt);
  }
  summarise("A3 explorer StoreReader.list, 1200 traces (30 runs)", listSamples);

  const renderListSamples: number[] = [];
  for (let i = 0; i < 10; i += 1) {
    const startedAt = performance.now();
    renderList(traces, null);
    renderListSamples.push(performance.now() - startedAt);
  }
  summarise("A3 explorer renderList, 1200 rows (10 runs)", renderListSamples);
  process.stdout.write(`A3 traces returned: ${String(traces.length)}\n`);

  const first = traces[0];
  const detailSamples: number[] = [];
  if (first !== undefined) {
    for (let i = 0; i < 30; i += 1) {
      const startedAt = performance.now();
      renderTrace(first.traceId, first.attempts);
      detailSamples.push(performance.now() - startedAt);
    }
    summarise("A3 explorer renderTrace, 1 attempt (30 runs)", detailSamples);
  }
  reader.close();
  rmSync(dir, { recursive: true, force: true });
}

await benchHappyPath();
await benchStore();
await benchExplorer();
if (process.argv.includes("--live")) {
  await benchWarmProbes();
} else {
  process.stdout.write("A2 skipped (pass --live for the testnet probe numbers)\n");
}
