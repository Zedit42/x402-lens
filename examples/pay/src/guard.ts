/**
 * The network gate, checked before anything is built.
 *
 * This package is the one place in the repository that can sign, and it signs
 * on **testnet only**. The check runs before any transaction is assembled: if
 * the passphrase that would be used is not `Networks.TESTNET`, the process
 * exits non-zero and no key, no transaction and no request is created.
 */

import { Networks } from "@stellar/stellar-sdk";

import { getNetworkPassphrase } from "@x402/stellar";

/** The only CAIP-2 network this package will touch. */
export const PAY_NETWORK = "stellar:testnet";

/**
 * The testnet passphrase as a plain string.
 *
 * `Networks.TESTNET` is a string enum, and comparing a string against an enum
 * member is refused by the lint rules; widening it once here keeps the
 * comparison honest without a cast at every call site.
 */
const TESTNET_PASSPHRASE: string = Networks.TESTNET;

/**
 * Refuses anything that is not the testnet passphrase.
 *
 * @param network - CAIP-2 id to resolve.
 * @param passphrase - The passphrase that network resolves to.
 * @throws Error when the network or its passphrase is not testnet.
 */
export function assertTestnet(network: string, passphrase: string): void {
  if (network !== PAY_NETWORK) {
    throw new Error(`examples/pay only pays on ${PAY_NETWORK}, refusing ${network}`);
  }
  if (passphrase !== TESTNET_PASSPHRASE) {
    throw new Error("resolved network passphrase is not the testnet passphrase; refusing to build");
  }
}

/**
 * Resolves the network this process would use and asserts it is testnet.
 *
 * @returns The passphrase, once it has been proved to be testnet's.
 */
export function resolveTestnet(): string {
  const network = process.env["X402_LENS_NETWORK"] ?? PAY_NETWORK;
  if (network !== PAY_NETWORK) {
    throw new Error(`examples/pay only pays on ${PAY_NETWORK}, refusing ${network}`);
  }
  const passphrase = getNetworkPassphrase(PAY_NETWORK);
  assertTestnet(PAY_NETWORK, passphrase);
  return passphrase;
}
