/**
 * The testnet gate, proved without a network.
 *
 * This package is the only place in the repository that signs, so the refusal
 * to sign anywhere but testnet is the property that makes the rest of it safe
 * to run unattended. None of these tests creates a keypair or a transaction.
 */

import { Networks } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import { assertTestnet, PAY_NETWORK, resolveTestnet } from "../src/guard.js";

describe("the testnet gate", () => {
  it("accepts the testnet network and its passphrase", () => {
    expect(() => {
      assertTestnet(PAY_NETWORK, Networks.TESTNET);
    }).not.toThrow();
  });

  it("refuses the mainnet passphrase even when asked for testnet", () => {
    expect(() => {
      assertTestnet(PAY_NETWORK, Networks.PUBLIC);
    }).toThrow(/not the testnet passphrase/);
  });

  it("refuses a mainnet network id before any passphrase is resolved", () => {
    expect(() => {
      assertTestnet("stellar:pubnet", Networks.PUBLIC);
    }).toThrow(/only pays on stellar:testnet/);
  });

  it("resolves the testnet passphrase and nothing else", () => {
    expect(resolveTestnet()).toBe(Networks.TESTNET);
  });

  it("refuses when the environment names another network", () => {
    const previous = process.env["X402_LENS_NETWORK"];
    process.env["X402_LENS_NETWORK"] = "stellar:pubnet";
    try {
      expect(() => resolveTestnet()).toThrow(/only pays on stellar:testnet/);
    } finally {
      if (previous === undefined) {
        delete process.env["X402_LENS_NETWORK"];
      } else {
        process.env["X402_LENS_NETWORK"] = previous;
      }
    }
  });
});
