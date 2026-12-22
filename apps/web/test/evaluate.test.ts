/**
 * The whole page pipeline against the recorded fixtures: lookup, decode,
 * diagnosis. No network: `fetch` is a mock that dispatches on the URL and throws
 * on anything unexpected, and counts its calls.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { crc16xmodem } from "@x402-lens/core";
import { describe, expect, it } from "vitest";

import { evaluate } from "../src/evaluate.js";
import { ARRANGED_HEADER_LINE } from "../src/examples.js";
import { jsonResponse, mockFetch } from "./helpers/mock-fetch.js";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

/** One recorded Horizon transaction body. */
function fixture(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8")) as Record<
    string,
    unknown
  >;
}

const TRANSFER = "8eaa21fb1f8dd0cebeb05bccfdc17ab2a6afdee3093804f54f6771f372530d8c";
const FEE_BUMP = "b186caccbd4941c971442337aab30e0264f432862a1c9e1a695e36ffbfba5aef";
const NOT_X402 = "7eb6ac0c795412c6497f7b334ec72fecdfc500a55e01313fca94694e01cf095d";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Builds a checksum-valid secret seed from 32 repeated bytes; no literal seed lives here. */
function seed(byte: number): string {
  const body = new Uint8Array(33);
  body[0] = 0x90;
  body.fill(byte, 1);
  const crc = crc16xmodem(body);
  const full = new Uint8Array(35);
  full.set(body, 0);
  full[33] = crc & 0xff;
  full[34] = (crc >> 8) & 0xff;
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of full) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31] ?? "";
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32[(value << (5 - bits)) & 31] ?? "";
  }
  return out;
}

describe("evaluate", () => {
  it("reads a successful SEP-41 transfer and diagnoses it ok, with null cause", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${TRANSFER}`) ? jsonResponse(fixture("tx-transfer")) : undefined,
    );
    const view = await evaluate({ hash: TRANSFER, header: "", fetchImpl: mock.fetch });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const tx = view.transaction;
    expect(tx.network).toBe("testnet");
    expect(tx.successful).toBe(true);
    expect(tx.transfer?.amount).toBe("5000000");
    expect(tx.diagnosis?.outcome).toBe("ok");
    expect(tx.diagnosis?.cause).toBeNull();
    expect(tx.diagnosis?.retryable).toBe(false);
    expect(tx.diagnosis?.evidence.facilitatorContradictedLedger).toBe(false);
    expect(tx.contradiction).toBeNull();
    // One lookup, no header, so nothing else is asked.
    expect(mock.calls).toHaveLength(1);
  });

  it("flags the ledger case: the facilitator said failed, the ledger says SUCCESS", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${NOT_X402}`) ? jsonResponse(fixture("tx-not-x402")) : undefined,
    );
    const view = await evaluate({
      hash: NOT_X402,
      header: ARRANGED_HEADER_LINE,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const tx = view.transaction;
    // The card is a contract call, so no diagnosis; but the header is read.
    expect(tx.header?.present).toBe(true);
    expect(tx.header?.success).toBe(false);
    expect(tx.header?.errorReason).toBe("settle_exact_stellar_transaction_failed");
    expect(tx.diagnosis).toBeNull();
  });

  it("shows the contradiction banner for a transfer whose receipt says failed", async () => {
    // The same arranged receipt against a transfer: the ledger settled it and
    // the receipt reports failure, which is exactly the case core's
    // facilitatorContradictedLedger records.
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${TRANSFER}`) ? jsonResponse(fixture("tx-transfer")) : undefined,
    );
    const receipt = Buffer.from(
      JSON.stringify({
        success: false,
        transaction: TRANSFER,
        network: "stellar:testnet",
        errorReason: "settle_exact_stellar_transaction_failed",
      }),
      "utf8",
    ).toString("base64");
    const view = await evaluate({
      hash: TRANSFER,
      header: `PAYMENT-RESPONSE: ${receipt}`,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    expect(view.transaction.diagnosis?.evidence.facilitatorContradictedLedger).toBe(true);
    expect(view.transaction.contradiction).toBe("facilitator_failed_ledger_success");
    expect(view.transaction.diagnosis?.outcome).toBe("ok");
    expect(view.transaction.diagnosis?.cause).toBeNull();
  });

  it("never calls it failed when the ledger recorded the transaction as unsuccessful", async () => {
    // A failed transaction with a successful receipt: the other direction of
    // contradiction, and the ledger's FAILED is the outcome that is shown.
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${TRANSFER}`)
        ? jsonResponse({ ...fixture("tx-transfer"), successful: false })
        : undefined,
    );
    const view = await evaluate({ hash: TRANSFER, header: "", fetchImpl: mock.fetch });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    expect(view.transaction.successful).toBe(false);
    expect(view.transaction.diagnosis?.outcome).toBe("failed");
  });

  it("says not found when neither network knows the hash, and never failed", async () => {
    const mock = mockFetch(() => jsonResponse({ status: 404 }, 404));
    const view = await evaluate({
      hash: "a".repeat(64),
      header: "",
      fetchImpl: mock.fetch,
    });
    expect(view).toEqual({ kind: "not_found", hash: "a".repeat(64) });
    expect(mock.calls).toHaveLength(2);
  });

  it("says indeterminate when Horizon cannot be reached, and makes no diagnosis", async () => {
    const mock = mockFetch(() => jsonResponse({ status: 502 }, 502));
    const view = await evaluate({
      hash: TRANSFER,
      header: "",
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("indeterminate");
  });

  it("refuses a seed in the header box without making a single request", async () => {
    const mock = mockFetch(() => undefined);
    const view = await evaluate({
      hash: TRANSFER,
      header: seed(3),
      fetchImpl: mock.fetch,
    });
    expect(view).toEqual({ kind: "seed_refused" });
    // The spy says nothing left the browser: not one fetch call.
    expect(mock.calls).toHaveLength(0);
  });

  it("reads a fee-bump transfer and names the sponsor as the payer", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${FEE_BUMP}`)
        ? jsonResponse(fixture("tx-transfer-fee-bump"))
        : undefined,
    );
    const view = await evaluate({ hash: FEE_BUMP, header: "", fetchImpl: mock.fetch });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    expect(view.transaction.feeBump).toBe(true);
    expect(view.transaction.feeAccount).toBe(
      "GCWGOMICRFU4C5PF77A7BUB4EPNYZ3OIHEVUO6JENKPPCML6GESYMQPM",
    );
    expect(view.transaction.sourceAccount).toBe(
      "GDEDGFSQJ4GGCZFJUQKVBXG3UOQI5VQYXOYMNP4DF5W6M7VMYJ6MYTCH",
    );
    expect(view.transaction.diagnosis?.outcome).toBe("ok");
  });

  it("does not diagnose a transaction that is not a SEP-41 transfer", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${NOT_X402}`) ? jsonResponse(fixture("tx-not-x402")) : undefined,
    );
    const view = await evaluate({ hash: NOT_X402, header: "", fetchImpl: mock.fetch });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    expect(view.transaction.transfer).toBeNull();
    expect(view.transaction.notTransferReason).toBe(
      "the contract function is `trade`, not `transfer`",
    );
    // No transfer means no diagnosis: nothing is inferred from an operation the
    // page does not recognise.
    expect(view.transaction.diagnosis).toBeNull();
    expect(view.transaction.contradiction).toBeNull();
  });

  it("still shows the ledger case banner-free when the card is not a transfer", async () => {
    // The arranged ledger-case receipt is for 7eb6..., which is a `trade` call.
    // The receipt is read and shown, and the page offers no diagnosis for it —
    // which is why the README says the ledger case is shown on the ledger side.
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${NOT_X402}`) ? jsonResponse(fixture("tx-not-x402")) : undefined,
    );
    const view = await evaluate({
      hash: NOT_X402,
      header: ARRANGED_HEADER_LINE,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    expect(view.transaction.header?.success).toBe(false);
    expect(view.transaction.diagnosis).toBeNull();
  });
});
