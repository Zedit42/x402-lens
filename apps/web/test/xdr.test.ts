/**
 * The envelope decode, against real testnet records.
 *
 * The fixtures in `test/fixtures/` are Horizon's own transaction bodies, kept
 * whole except for the fields the page never reads. The decoder must find the
 * transfer in the ones that are one, refuse the one that is not, and apply the
 * four-condition x402 shape rule to all of them.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { decodeEnvelope } from "../src/xdr.js";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures");

/** Reads one fixture's envelope. */
function envelope(name: string): string {
  const parsed = JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8")) as {
    envelope_xdr: string;
  };
  return parsed.envelope_xdr;
}

describe("decodeEnvelope", () => {
  it("reads the SEP-41 transfer, with the contract as a C... strkey", () => {
    const decoded = decodeEnvelope(envelope("tx-transfer"));
    expect(decoded).not.toBeNull();
    expect(decoded?.transfer).toEqual({
      contract: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
      from: "GC4AHT7OJ4IX2GXOTPIHBWIQLQ4JFIEPZ4ZCIG3DZRO7PX2VJMXUVNSA",
      to: "GDKJHKXM7Z5OHYLXMLBU4OMWATSHK5HXIKCSQIRLTV62AIRNPAPX7EVH",
      amount: "5000000",
    });
    expect(decoded?.feeBump).toBe(false);
    expect(decoded?.operationCount).toBe(1);
    expect(decoded?.notTransferReason).toBeNull();
  });

  it("names the fee payer as the sponsor on a fee-bump envelope", () => {
    const decoded = decodeEnvelope(envelope("tx-transfer-fee-bump"));
    expect(decoded?.feeBump).toBe(true);
    // The sponsor pays, the inner transaction keeps its own source.
    expect(decoded?.feeAccount).toBe("GCWGOMICRFU4C5PF77A7BUB4EPNYZ3OIHEVUO6JENKPPCML6GESYMQPM");
    expect(decoded?.transfer?.from).toBe(
      "GDEDGFSQJ4GGCZFJUQKVBXG3UOQI5VQYXOYMNP4DF5W6M7VMYJ6MYTCH",
    );
    expect(decoded?.transfer?.amount).toBe("10000000");
    expect(decoded?.transfer?.contract).toBe(
      "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    );
  });

  it("names the contract function that is not a transfer, and reads no transfer", () => {
    // 7eb6... is an invokeHostFunction op on a DEX taking eleven arguments of
    // shapes this reader has no reason to know. The function name rules it out
    // before a single argument is read.
    const decoded = decodeEnvelope(envelope("tx-not-x402"));
    expect(decoded?.transfer).toBeNull();
    expect(decoded?.notTransferReason).toBe("the contract function is `trade`, not `transfer`");
  });

  it("reports a plain payment operation as not a contract call", () => {
    const decoded = decodeEnvelope(envelope("tx-failed"));
    expect(decoded).not.toBeNull();
    expect(decoded?.transfer).toBeNull();
    expect(decoded?.notTransferReason).toContain("not a contract call");
  });

  it("calls the one transaction with the x402 shape shaped", () => {
    // e142... is the only fixture a facilitator would accept: the payer does
    // not source the transaction, an authorization entry names the payer, and
    // the root invocation has no sub-invocations.
    const decoded = decodeEnvelope(envelope("tx-x402-shaped"));
    expect(decoded?.transfer).toEqual({
      contract: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
      from: "GAUVRPKPQBL2S64JS32M3E2RZIXPCT5XNIKZR2GEYHTHG5VIEGC7GWGO",
      to: "GAAXKBJDUEHU5GHMIP3XYAZZFTV7K6X3DF6AD2BHVUZPOAI5WDD5KYU5",
      amount: "10000000",
    });
    expect(decoded?.shape).toEqual({ shaped: true, reason: null });
    expect(decoded?.entries).toEqual([
      {
        credentials: "address",
        address: "GAUVRPKPQBL2S64JS32M3E2RZIXPCT5XNIKZR2GEYHTHG5VIEGC7GWGO",
        subInvocations: 0,
      },
    ]);
    // The facilitator pays; the payer only authorized the transfer.
    expect(decoded?.sourceAccount).toBe("GBW27SEQMS7FM7TRJAOYYQGAVVJQ2SCLZSECEDMPTOEQCC4QARX26BTG");
    expect(decoded?.feeBump).toBe(false);
  });

  it("calls a transfer whose payer sent the transaction itself not x402-shaped", () => {
    // 8eaa...: the source is the payer and the authorization entry is
    // `source_account`. A facilitator builds the settlement from its own
    // account, so this never was an x402 payment, however much it looks like a
    // transfer.
    const decoded = decodeEnvelope(envelope("tx-transfer"));
    expect(decoded?.shape.shaped).toBe(false);
    expect(decoded?.shape.reason).toContain("the payer is the transaction's own source");
    expect(decoded?.entries).toEqual([
      { credentials: "source_account", address: null, subInvocations: 0 },
    ]);
  });

  it("calls a fee-bump transfer whose payer is still the source not x402-shaped", () => {
    // b186...: a sponsor paid the fee, but the inner transaction's source is
    // still the transfer's sender and the entry still says source_account.
    const decoded = decodeEnvelope(envelope("tx-transfer-fee-bump"));
    expect(decoded?.feeBump).toBe(true);
    expect(decoded?.shape.shaped).toBe(false);
    expect(decoded?.shape.reason).toContain("the payer is the transaction's own source");
    expect(decoded?.entries).toEqual([
      { credentials: "source_account", address: null, subInvocations: 0 },
    ]);
  });

  it("calls our own settled payment shaped, with the payer authorizing and the facilitator paying", () => {
    // f503... is the payment examples/pay made on testnet: the facilitator
    // sourced and fee-bumped the settlement, the payer signed the authorization
    // entry, and the root invocation has no sub-invocations. All four
    // conditions hold, which is why the page calls it x402-shaped.
    const decoded = decodeEnvelope(envelope("tx-ours"));
    expect(decoded?.transfer).toEqual({
      contract: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
      from: "GBG37BBWP7LBNNHDD5NEDVV7QNRQCHEJOZFLZI2DMZN6O7NYV6C3TX4L",
      to: "GCNMGODQUJAEU66AF2ZQZHPGNJVAUTGEQE3G3T5B2OLPLH5HPFZKE5PS",
      amount: "1000000",
    });
    expect(decoded?.shape).toEqual({ shaped: true, reason: null });
    expect(decoded?.feeBump).toBe(true);
    // The sponsor pays the fee and sources the settlement; the payer is not it.
    expect(decoded?.feeAccount).toBe("GC5OLUZ4WANPN6VT7YGTK2SRMZG762KOVKJXHWIO4K57UBASO2FMNRET");
    expect(decoded?.sourceAccount).toBe("GC6CSXBV4C6RL3HEDTW57KXYXSSXKAWKGYDEOSATXM3XNKXSR2VRYN3K");
    expect(decoded?.entries).toEqual([
      {
        credentials: "address",
        address: "GBG37BBWP7LBNNHDD5NEDVV7QNRQCHEJOZFLZI2DMZN6O7NYV6C3TX4L",
        subInvocations: 0,
      },
    ]);
  });

  it("has no shape to speak of when there is no transfer", () => {
    const decoded = decodeEnvelope(envelope("tx-not-x402"));
    expect(decoded?.shape).toEqual({
      shaped: false,
      reason: "there is no SEP-41 transfer to check",
    });
    expect(decoded?.entries).toBeNull();
  });

  it("returns null for garbage rather than throwing", () => {
    expect(decodeEnvelope("not base64 at all")).toBeNull();
    expect(decodeEnvelope("AAAA")).toBeNull();
  });
});
