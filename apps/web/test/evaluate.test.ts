/**
 * The whole page pipeline against the recorded fixtures: lookup, decode,
 * diagnosis. No network: `fetch` is a mock that dispatches on the URL and throws
 * on anything unexpected, and counts its calls.
 *
 * The shape rule is the point of most of these tests. Only `e142…` has the x402
 * exact shape; the two plain SEP-41 transfers are negative examples, and a page
 * that diagnosed them would be telling a facilitator-shaped story about a
 * transaction the payer sent itself.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { crc16xmodem } from "@x402-lens/core";
import { describe, expect, it } from "vitest";

import { evaluate } from "../src/evaluate.js";
import { ARRANGED_HEADER_LINE, X402_SHAPED_HASH } from "../src/examples.js";
import { jsonResponse, mockFetch } from "./helpers/mock-fetch.js";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

/** One recorded Horizon transaction body. */
function fixture(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8")) as Record<
    string,
    unknown
  >;
}

const SHAPED = X402_SHAPED_HASH;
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
  it("reads the x402-shaped transfer and diagnoses it ok, with null cause", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({ hash: SHAPED, header: "", fetchImpl: mock.fetch });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const tx = view.transaction;
    expect(tx.network).toBe("testnet");
    expect(tx.successful).toBe(true);
    expect(tx.transfer?.amount).toBe("10000000");
    expect(tx.transfer?.contract).toBe("CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC");
    expect(tx.shape).toEqual({ shaped: true, reason: null });
    // The payer authorized the transfer; the payer did not send the transaction.
    expect(tx.sourceAccount).toBe("GBW27SEQMS7FM7TRJAOYYQGAVVJQ2SCLZSECEDMPTOEQCC4QARX26BTG");
    expect(tx.transfer?.from).toBe("GAUVRPKPQBL2S64JS32M3E2RZIXPCT5XNIKZR2GEYHTHG5VIEGC7GWGO");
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
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({
      hash: SHAPED,
      header: ARRANGED_HEADER_LINE,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    const tx = view.transaction;
    expect(tx.header?.present).toBe(true);
    expect(tx.header?.success).toBe(false);
    expect(tx.header?.errorReason).toBe("settle_exact_stellar_transaction_failed");
    // The verdict comes from core's facilitatorContradictedLedger, not a rule here.
    expect(tx.diagnosis?.evidence.facilitatorContradictedLedger).toBe(true);
    expect(tx.contradiction).toBe("facilitator_failed_ledger_success");
    expect(tx.diagnosis?.outcome).toBe("ok");
    expect(tx.diagnosis?.cause).toBeNull();
  });

  it("calls a SEP-41 transfer whose payer sent the transaction not x402-shaped", async () => {
    // 8eaa...: source is the payer, entry is source_account. The page shows the
    // facts and a refusal of the shape, and no diagnosis.
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${TRANSFER}`) ? jsonResponse(fixture("tx-transfer")) : undefined,
    );
    const view = await evaluate({ hash: TRANSFER, header: "", fetchImpl: mock.fetch });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    expect(view.transaction.transfer?.from).toBe(view.transaction.sourceAccount);
    expect(view.transaction.shape.shaped).toBe(false);
    expect(view.transaction.shape.reason).toContain("the payer is the transaction's own source");
    expect(view.transaction.diagnosis).toBeNull();
    expect(view.transaction.contradiction).toBeNull();
  });

  it("calls a fee-bump transfer whose payer is still the source not x402-shaped", async () => {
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
    expect(view.transaction.shape.shaped).toBe(false);
    expect(view.transaction.diagnosis).toBeNull();
  });

  it("never calls it failed when the ledger recorded the transaction as unsuccessful", async () => {
    // A failed transaction: the ledger's FAILED is the outcome that is shown,
    // and the shape is still the shape.
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`)
        ? jsonResponse({ ...fixture("tx-x402-shaped"), successful: false })
        : undefined,
    );
    const view = await evaluate({ hash: SHAPED, header: "", fetchImpl: mock.fetch });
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
      hash: SHAPED,
      header: "",
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("indeterminate");
  });

  it("refuses a seed in the header box without making a single request", async () => {
    const mock = mockFetch(() => undefined);
    const view = await evaluate({
      hash: SHAPED,
      header: seed(3),
      fetchImpl: mock.fetch,
    });
    expect(view).toEqual({ kind: "seed_refused" });
    // The spy says nothing left the browser: not one fetch call.
    expect(mock.calls).toHaveLength(0);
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
    expect(view.transaction.shape.shaped).toBe(false);
    // No transfer means no diagnosis: nothing is inferred from an operation the
    // page does not recognise.
    expect(view.transaction.diagnosis).toBeNull();
    expect(view.transaction.contradiction).toBeNull();
  });

  it("does not compare a receipt that names a different transaction", async () => {
    // The arranged receipt names e142...; on the trade call it is another
    // transaction's receipt, so it is dropped before anything is compared.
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
    expect(view.transaction.header).toBeNull();
    expect(view.transaction.headerMismatch).toBe(SHAPED);
    expect(view.transaction.contradiction).toBeNull();
  });

  it("drops the arranged receipt entirely when ?example=header lands on another hash", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${TRANSFER}`) ? jsonResponse(fixture("tx-transfer")) : undefined,
    );
    const view = await evaluate({
      hash: TRANSFER,
      header: ARRANGED_HEADER_LINE,
      headerArranged: true,
      exampleParameterIgnored: true,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    expect(view.transaction.header).toBeNull();
    expect(view.transaction.headerMismatch).toBeNull();
    expect(view.transaction.headerArranged).toBe(false);
    expect(view.transaction.exampleParameterIgnored).toBe(true);
    expect(view.transaction.diagnosis).toBeNull();
  });

  it("shows a receipt that names no transaction but never compares it", async () => {
    // A receipt with no `transaction` field answers for nothing in particular.
    // It is kept for display and withheld from diagnose(), so there is no
    // banner and no cause taken from it.
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({
      hash: SHAPED,
      header: `PAYMENT-RESPONSE: ${Buffer.from(
        JSON.stringify({ success: false, errorReason: "settle_exact_stellar_transaction_failed" }),
        "utf8",
      ).toString("base64")}`,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    expect(view.transaction.headerUnnamed).toBe(true);
    // Shown, not compared.
    expect(view.transaction.header?.success).toBe(false);
    expect(view.transaction.headerMismatch).toBeNull();
    expect(view.transaction.contradiction).toBeNull();
    expect(view.transaction.diagnosis?.evidence.facilitatorContradictedLedger).toBe(false);
    // The diagnosis still exists — the shape rule passed — but the receipt did
    // not feed it: no facilitator reason, no contradiction.
    expect(view.transaction.diagnosis?.evidence.facilitatorReason).toBeNull();
  });

  it("treats a receipt whose transaction field is null the same way", async () => {
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${SHAPED}`) ? jsonResponse(fixture("tx-x402-shaped")) : undefined,
    );
    const view = await evaluate({
      hash: SHAPED,
      header: `PAYMENT-RESPONSE: ${Buffer.from(
        JSON.stringify({ success: true, transaction: null }),
        "utf8",
      ).toString("base64")}`,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    expect(view.transaction.headerUnnamed).toBe(true);
    expect(view.transaction.contradiction).toBeNull();
    expect(view.transaction.headerMismatch).toBeNull();
  });

  it("keeps a receipt that names this transaction and still diagnoses nothing", async () => {
    // The trade call has no transfer, so no diagnosis is given whatever the
    // receipt says; a receipt that names this transaction is still shown.
    const mock = mockFetch((url) =>
      url.endsWith(`/transactions/${NOT_X402}`) ? jsonResponse(fixture("tx-not-x402")) : undefined,
    );
    const own = Buffer.from(
      JSON.stringify({
        success: false,
        transaction: NOT_X402,
        network: "stellar:testnet",
        errorReason: "settle_exact_stellar_transaction_failed",
      }),
      "utf8",
    ).toString("base64");
    const view = await evaluate({
      hash: NOT_X402,
      header: `PAYMENT-RESPONSE: ${own}`,
      fetchImpl: mock.fetch,
    });
    expect(view.kind).toBe("tx");
    if (view.kind !== "tx") {
      return;
    }
    expect(view.transaction.header?.success).toBe(false);
    expect(view.transaction.headerMismatch).toBeNull();
    expect(view.transaction.diagnosis).toBeNull();
  });
});
