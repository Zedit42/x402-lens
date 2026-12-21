/**
 * A signer that refuses to sign, so a capture can say "this failed before
 * signing".
 *
 * Scenarios 1 and 2 — missing trustline and insufficient balance — are raised
 * by `@x402/stellar`'s own simulation checks *before* the auth entry is signed
 * (`dist/cjs/exact/client/index.js:291` and `:327` are the two
 * `handleSimulationResult` calls; `signAuthEntries` sits between them). A
 * signer whose `signAuthEntry` throws proves the same thing at capture time:
 * if the capture still produced a `TrustlineMissingError`, no signature was
 * ever asked for.
 *
 * This is also why those two scenarios need no seed at all: they can be
 * captured against any testnet account, with nothing that can sign.
 */

/** A signer that throws if anything tries to sign with it. */
export function refuseToSign(address: string) {
  return {
    address,
    signAuthEntry: (): never => {
      throw new Error(
        "capture: signing was requested, so this failure did not happen before signing",
      );
    },
  };
}
