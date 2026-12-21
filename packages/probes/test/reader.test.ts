import { describe, expect, it } from "vitest";
import type { AccountSnapshot } from "@x402-lens/core";

import {
  ORDINARY_BALANCE,
  TARGET,
  fixtureTransport,
  mockTransport,
  reply,
} from "./helpers/mock-rpc.js";
import { fixture, fixtureResult } from "./fixtures/index.js";
import { LedgerReader, ProbeIndeterminateError } from "../src/index.js";

const ASSET = {
  code: "USDC",
  issuer: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
};

/** The account the account-missing fixture was recorded for. */
const MISSING_ACCOUNT = "GBNMUT5CALWQFCHWOFHA76UAGWND27NULWWZWF7OCW5LHHGSIWD4KYDC";

/** A reader wired to a transport, so every read is counted. */
function readerFor(transport: ReturnType<typeof mockTransport>, options: object = {}) {
  return new LedgerReader({
    url: "https://mock.invalid",
    fetchImpl: transport.fetch,
    ...options,
  });
}

describe("readAccount — trustline missing", () => {
  it("diagnostic event text from the ledger becomes trustlineExists=false", async () => {
    const transport = fixtureTransport({
      simulateTransaction: () => reply(fixtureResult("rpc_trustline_missing")),
    });
    const reader = readerFor(transport);
    const snapshot = await reader.readAccount({
      account: TARGET,
      asset: ASSET,
      network: "stellar:testnet",
    });
    expect(snapshot.exists).toBe(true);
    expect(snapshot.trustlineExists).toBe(false);
    expect(snapshot.assetBalance).toBeNull();
    expect(typeof snapshot.nativeBalance).toBe("string");
    expect(transport.counts).toEqual({ getLedgerEntries: 1, simulateTransaction: 1 });
    expect(transport.unexpected).toEqual([]);
  });
});

describe("readAccount — account missing", () => {
  it("an empty getLedgerEntries result is a fact, not an error", async () => {
    const transport = mockTransport({
      getLedgerEntries: () => reply(fixtureResult("rpc_account_missing")),
    });
    const reader = readerFor(transport);
    const snapshot = await reader.readAccount({
      account: MISSING_ACCOUNT,
      asset: ASSET,
      network: "stellar:testnet",
    });
    expect(snapshot).toEqual<AccountSnapshot>({
      exists: false,
      nativeBalance: null,
      trustlineExists: null,
      trustlineLimit: null,
      assetBalance: null,
    });
    // A missing account is decided by the first read alone: no balance
    // simulation is sent for an account that is not there.
    expect(transport.counts).toEqual({ getLedgerEntries: 1 });
    expect(transport.unexpected).toEqual([]);
  });
});

describe("readAccount — balance present", () => {
  it("an i128 result becomes an integer stroop string", async () => {
    const transport = fixtureTransport();
    const reader = readerFor(transport);
    const snapshot = await reader.readAccount({
      account: TARGET,
      asset: ASSET,
      network: "stellar:testnet",
    });
    expect(snapshot.trustlineExists).toBe(true);
    expect(snapshot.assetBalance).toBe(ORDINARY_BALANCE);
    expect(typeof snapshot.assetBalance).toBe("string");
    expect(transport.counts).toEqual({ getLedgerEntries: 1, simulateTransaction: 1 });
  });
});

describe("readAccount — an unrecognised diagnostic message is indeterminate", () => {
  it("throws rather than guessing trustline or balance", async () => {
    const transport = fixtureTransport({
      simulateTransaction: () =>
        reply({ error: "HostError: Error(Contract, #99)", events: [], latestLedger: 1 }),
    });
    const reader = readerFor(transport);
    await expect(
      reader.readAccount({ account: TARGET, asset: ASSET, network: "stellar:testnet" }),
    ).rejects.toBeInstanceOf(ProbeIndeterminateError);
  });

  it("the raw message is kept in the error's reason", async () => {
    const transport = fixtureTransport({
      simulateTransaction: () =>
        reply({ error: "HostError: Error(Contract, #99)", events: [], latestLedger: 1 }),
    });
    const reader = readerFor(transport);
    const error = await reader
      .readAccount({ account: TARGET, asset: ASSET, network: "stellar:testnet" })
      .then(
        () => null,
        (e: unknown) => e as ProbeIndeterminateError,
      );
    expect(error).toBeInstanceOf(ProbeIndeterminateError);
    expect(error?.reason).toContain("Error(Contract, #99)");
  });
});

describe("readAccount — transport failures are indeterminate", () => {
  it("HTTP 500 becomes a ProbeIndeterminateError", async () => {
    const transport = mockTransport({
      getLedgerEntries: () => new Response("boom", { status: 500 }),
    });
    const reader = readerFor(transport);
    await expect(
      reader.readAccount({ account: TARGET, asset: ASSET, network: "stellar:testnet" }),
    ).rejects.toBeInstanceOf(ProbeIndeterminateError);
    expect(transport.counts).toEqual({ getLedgerEntries: 1 });
  });

  it("a 500 on the simulation is indeterminate too, after the account read succeeded", async () => {
    const transport = fixtureTransport({
      simulateTransaction: () => new Response("boom", { status: 500 }),
    });
    const reader = readerFor(transport);
    const error = await reader
      .readAccount({ account: TARGET, asset: ASSET, network: "stellar:testnet" })
      .then(
        () => null,
        (e: unknown) => e as ProbeIndeterminateError,
      );
    expect(error?.reason).toContain("HTTP 500");
    expect(transport.counts).toEqual({ getLedgerEntries: 1, simulateTransaction: 1 });
  });

  it("a timeout aborts the request and is reported as a timeout", async () => {
    const transport = mockTransport({
      getLedgerEntries: ({ signal }) => {
        // Never answers on its own: only the abort signal ends this. The mock
        // listens to the signal the way a real fetch does, so the test proves
        // the controller actually cancels the request instead of merely
        // timing out.
        return new Promise<Response>((_resolve, reject) => {
          signal?.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        });
      },
    });
    const reader = readerFor(transport, { timeoutMs: 20 });
    const error = await reader
      .readAccount({ account: TARGET, asset: ASSET, network: "stellar:testnet" })
      .then(
        () => null,
        (e: unknown) => e as ProbeIndeterminateError,
      );
    expect(error).toBeInstanceOf(ProbeIndeterminateError);
    expect(error?.reason).toContain("timed out");
    expect(transport.counts).toEqual({ getLedgerEntries: 1 });
  });

  it("a connection error becomes indeterminate with its raw reason", async () => {
    const transport = mockTransport({
      getLedgerEntries: () => {
        throw new Error("connect ECONNREFUSED 127.0.0.1:8000");
      },
    });
    const reader = readerFor(transport);
    const error = await reader
      .readAccount({ account: TARGET, asset: ASSET, network: "stellar:testnet" })
      .then(
        () => null,
        (e: unknown) => e as ProbeIndeterminateError,
      );
    expect(error).toBeInstanceOf(ProbeIndeterminateError);
    expect(error?.reason).toContain("ECONNREFUSED");
  });

  it("an unknown network is indeterminate, not a silent default", async () => {
    const transport = fixtureTransport();
    const reader = readerFor(transport);
    await expect(
      reader.readAccount({ account: TARGET, asset: ASSET, network: "stellar:devnet" }),
    ).rejects.toBeInstanceOf(ProbeIndeterminateError);
    // Nothing was sent: the network is checked before the first call.
    expect(transport.totalCalls()).toBe(0);
  });
});

describe("cache", () => {
  it("a second read inside the TTL makes no further RPC call", async () => {
    const transport = fixtureTransport();
    const reader = readerFor(transport, { cacheTtlMs: 5000, now: () => 1000 });
    await reader.readAccount({ account: TARGET, asset: ASSET, network: "stellar:testnet" });
    const afterFirst = transport.totalCalls();
    await reader.readAccount({ account: TARGET, asset: ASSET, network: "stellar:testnet" });
    expect(transport.totalCalls()).toBe(afterFirst);
    expect(transport.counts).toEqual({ getLedgerEntries: 1, simulateTransaction: 1 });
  });

  it("the entry expires once the fake clock passes the TTL", async () => {
    let clock = 1000;
    const transport = fixtureTransport();
    const reader = readerFor(transport, { cacheTtlMs: 5000, now: () => clock });
    await reader.readAccount({ account: TARGET, asset: ASSET, network: "stellar:testnet" });
    const afterFirst = transport.totalCalls();
    clock += 5001;
    await reader.readAccount({ account: TARGET, asset: ASSET, network: "stellar:testnet" });
    expect(transport.totalCalls()).toBeGreaterThan(afterFirst);
    // The second read is a full round trip: both methods, once more each.
    expect(transport.counts).toEqual({ getLedgerEntries: 2, simulateTransaction: 2 });
  });

  it("holds at 4.9s and refetches at 5.1s on a fake clock, with no real waiting", async () => {
    let clock = 1_000_000;
    const transport = fixtureTransport();
    const reader = readerFor(transport, { cacheTtlMs: 5000, now: () => clock });
    const input = { account: TARGET, asset: ASSET, network: "stellar:testnet" };

    await reader.readAccount(input);
    expect(transport.counts).toEqual({ getLedgerEntries: 1, simulateTransaction: 1 });

    // 4.9s: still inside the TTL, so the cached snapshot answers.
    clock += 4900;
    await reader.readAccount(input);
    expect(transport.counts).toEqual({ getLedgerEntries: 1, simulateTransaction: 1 });

    // 5.1s past the entry's creation: one more full round trip.
    clock = 1_000_000 + 5100;
    await reader.readAccount(input);
    expect(transport.counts).toEqual({ getLedgerEntries: 2, simulateTransaction: 2 });
    expect(transport.unexpected).toEqual([]);
  });

  it("the key is account + asset + network, so a different asset contract misses", async () => {
    const transport = fixtureTransport();
    const reader = readerFor(transport, { cacheTtlMs: 5000, now: () => 1000 });
    await reader.readAccount({ account: TARGET, asset: ASSET, network: "stellar:testnet" });
    const afterFirst = transport.totalCalls();
    await reader.readAccount({
      account: TARGET,
      asset: {
        code: ASSET.code,
        issuer: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
      },
      network: "stellar:testnet",
    });
    expect(transport.totalCalls()).toBeGreaterThan(afterFirst);
    expect(transport.counts).toEqual({ getLedgerEntries: 2, simulateTransaction: 2 });
  });

  it("the same contract under a different code is the same read, so it hits", async () => {
    // The contract address is what is read; the code is a label the 402 carries.
    // Two labels for one contract are one question, so one RPC round trip.
    const transport = fixtureTransport();
    const reader = readerFor(transport, { cacheTtlMs: 5000, now: () => 1000 });
    await reader.readAccount({ account: TARGET, asset: ASSET, network: "stellar:testnet" });
    const afterFirst = transport.totalCalls();
    await reader.readAccount({
      account: TARGET,
      asset: { code: "USDX", issuer: ASSET.issuer },
      network: "stellar:testnet",
    });
    expect(transport.totalCalls()).toBe(afterFirst);
    expect(transport.counts).toEqual({ getLedgerEntries: 1, simulateTransaction: 1 });
  });
});

describe("readTransaction", () => {
  it("sends getTransaction, and only getTransaction", async () => {
    const transport = mockTransport({
      getTransaction: () => reply({ status: "SUCCESS", ledger: 6370147 }),
    });
    const reader = readerFor(transport);
    const snapshot = await reader.readTransaction({
      hash: "a".repeat(64),
      network: "stellar:testnet",
    });
    expect(snapshot).toEqual({ outcome: "success", ledger: 6370147 });
    expect(transport.counts).toEqual({ getTransaction: 1 });
    expect(transport.unexpected).toEqual([]);
  });

  it("an unreadable status is unknown, not a settlement", async () => {
    const transport = mockTransport({
      getTransaction: () => reply({ status: "SOMETHING_NEW", ledger: null }),
    });
    const reader = readerFor(transport);
    const snapshot = await reader.readTransaction({
      hash: "a".repeat(64),
      network: "stellar:testnet",
    });
    expect(snapshot.outcome).toBe("unknown");
  });
});

describe("readAccount — the fixture really is the recorded reply", () => {
  it("keeps the ledger's own strings", () => {
    const result = fixtureResult("rpc_trustline_missing") as { error: string; events: string[] };
    expect(result.error).toBe("HostError: Error(Contract, #13)");
    expect(result.events).toHaveLength(2);
  });

  it("the account fixture carries an xdr entry", () => {
    const parsed = fixture("rpc_account_present") as {
      response: { result: { entries: Array<{ xdr: string }> } };
    };
    expect(parsed.response.result.entries[0]?.xdr).toMatch(/^[A-Za-z0-9+/=]+$/);
  });
});
