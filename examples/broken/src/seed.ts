/**
 * The only place in this repository that reads a secret seed.
 *
 * `examples/broken` is the demo: it has to produce real failures on testnet, so
 * it needs a real signer. Everything else — core, probes, mcp, store — is
 * forbidden from importing a signing primitive, and this package is forbidden
 * from being imported by them (eslint, eslint.config.js).
 *
 * The seed comes from the environment and nowhere else: not a file, not an
 * argument, not a default. It is read once, handed to the signer, and never
 * logged, never put in a fixture, never returned. When it is missing the
 * scripts say which variable they need and stop — they do not crash and they do
 * not invent one.
 */

import { createEd25519Signer } from "@x402/stellar";

/** The environment variable that carries the demo payer's seed. */
export const SEED_ENV = "X402_LENS_EXAMPLE_SEED";

/** The signer the demo scripts sign with. */
export interface DemoSigner {
  /** The payer's public key. Safe to log; it is a public key. */
  address: string;
  /** The SDK signer these scripts hand to `ExactStellarScheme`. */
  signer: ReturnType<typeof createEd25519Signer>;
}

/**
 * Reads the demo payer's seed from the environment.
 *
 * @returns The signer, or null when the variable is unset. Never returns the
 * seed itself and never includes it in a message.
 */
export function readDemoSigner(env: NodeJS.ProcessEnv = process.env): DemoSigner | null {
  const seed = env[SEED_ENV];
  if (seed === undefined || seed.trim() === "") {
    return null;
  }
  const signer = createEd25519Signer(seed.trim(), "stellar:testnet");
  // `address` is the public key: the signer exposes it precisely so it can be
  // shown. The seed never leaves the signer.
  return { address: signer.address, signer };
}

/** The sentence the scripts print when the seed is missing. */
export const MISSING_SEED_MESSAGE =
  `No demo payer configured. Set ${SEED_ENV} to a funded testnet secret seed ` +
  "to run the live scenarios; the fixture-driven tests run without it.";
