import { describe, expect, it } from "vitest";

import { fixtureTransport, mockTransport, reply } from "./helpers/mock-rpc.js";
import { fixtureResult } from "./fixtures/index.js";
import { LedgerReader, runProbes } from "../src/index.js";

const ASSET = {
  code: "USDC",
  issuer: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
};
const PAYER = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";
const PAYEE = "GA222IF5CAODCVDK7IAACYHQDDERQFZXF66QYIXJ7S347HC3EPWEWLWO";

const INPUT = { payer: PAYER, payee: PAYEE, asset: ASSET, network: "stellar:testnet" };

function readerFor(transport: ReturnType<typeof mockTransport>): LedgerReader {
  return new LedgerReader({ url: "https://mock.invalid", fetchImpl: transport.fetch });
}

describe("runProbes — both accounts, in parallel", () => {
  it("reads payer and payee and labels each snapshot with its role", async () => {
    const transport = fixtureTransport();
    const run = await runProbes(readerFor(transport), INPUT);
    expect(run.results.payer?.trustlineExists).toBe(true);
    expect(run.results.payee?.trustlineExists).toBe(true);
    expect(run.indeterminate).toEqual([]);
    expect(run.results.simulationError).toBeNull();
    // Two accounts, two reads each, one of each method per account.
    expect(transport.counts).toEqual({ getLedgerEntries: 2, simulateTransaction: 2 });
    expect(transport.unexpected).toEqual([]);
  });

  it("one failing read leaves the other snapshot usable", async () => {
    let answered = 0;
    const transport = fixtureTransport({
      getLedgerEntries: () => {
        // One of the two account reads fails, the other answers normally. Which
        // account is the unlucky one is not what this test is about; that one
        // read fails and the other one still lands is.
        answered += 1;
        return answered === 1
          ? new Response("upstream boom", { status: 500 })
          : reply(fixtureResult("rpc_account_present"));
      },
    });
    const run = await runProbes(readerFor(transport), INPUT);
    const snaps = [run.results.payer, run.results.payee];
    expect(snaps.filter((s) => s !== null)).toHaveLength(1);
    expect(run.indeterminate).toHaveLength(1);
    expect(run.indeterminate[0]).toContain("HTTP 500");
    expect(run.results.simulationError).toContain("HTTP 500");
    // The healthy account still got its simulation; the failed one did not.
    expect(transport.counts["simulateTransaction"]).toBe(1);
  });

  it("both failing yields two null snapshots and both raw reasons", async () => {
    const transport = mockTransport({
      getLedgerEntries: () => new Response("boom", { status: 503 }),
    });
    const run = await runProbes(readerFor(transport), INPUT);
    expect(run.results.payer).toBeNull();
    expect(run.results.payee).toBeNull();
    expect(run.indeterminate).toHaveLength(2);
    expect(run.results.simulationError).toContain("HTTP 503");
    expect(transport.counts).toEqual({ getLedgerEntries: 2 });
    expect(transport.unexpected).toEqual([]);
  });

  it("does not read the same account twice when payer and payee coincide", async () => {
    const transport = fixtureTransport();
    await runProbes(readerFor(transport), { ...INPUT, payee: PAYER });
    // one getLedgerEntries + one simulateTransaction, for one account
    expect(transport.totalCalls()).toBe(2);
    expect(transport.counts).toEqual({ getLedgerEntries: 1, simulateTransaction: 1 });
  });

  it("a missing payee account is a snapshot, not an indeterminate", async () => {
    const transport = fixtureTransport();
    const run = await runProbes(readerFor(transport), { ...INPUT, payee: null });
    expect(run.results.payee).toBeNull();
    expect(run.indeterminate).toEqual([]);
    expect(transport.counts).toEqual({ getLedgerEntries: 1, simulateTransaction: 1 });
  });

  it("a payee with no trustline is reported under the payee, separately from the payer", async () => {
    const transport = mockTransport({
      getLedgerEntries: () => reply(fixtureResult("rpc_account_present")),
      simulateTransaction: () => {
        // The payer's balance call succeeds; the payee's hits the missing
        // trustline. The transaction body carries the account as an ScVal, so
        // the two calls are told apart by which request arrived first — the
        // payer is read first by construction.
        return transport.counts["simulateTransaction"] === 1
          ? reply(fixtureResult("rpc_low_balance"))
          : reply(fixtureResult("rpc_trustline_missing"));
      },
    });
    const run = await runProbes(readerFor(transport), INPUT);
    expect(run.results.payer?.trustlineExists).toBe(true);
    expect(run.results.payee?.trustlineExists).toBe(false);
    expect(run.results.simulationError).toBeNull();
    expect(transport.counts).toEqual({ getLedgerEntries: 2, simulateTransaction: 2 });
  });
});

describe("runProbes — no probes for an empty target set", () => {
  it("makes no RPC call when there is nothing to read", async () => {
    const transport = fixtureTransport();
    const run = await runProbes(readerFor(transport), { ...INPUT, payer: null, payee: null });
    expect(run.results.payer).toBeNull();
    expect(run.results.payee).toBeNull();
    expect(run.indeterminate).toEqual([]);
    expect(transport.totalCalls()).toBe(0);
  });
});
