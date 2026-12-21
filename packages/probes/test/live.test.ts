/**
 * Opt-in tests against the public testnet.
 *
 * These are the only tests in the repository that touch the network, and they
 * are off unless `X402_LENS_LIVE=1` is set:
 *
 *   X402_LENS_LIVE=1 pnpm -C packages/probes test
 *
 * CI never sets the flag, so the suite stays deterministic. Run them by hand
 * after changing anything in `src/`, because the fixtures only prove the parser
 * still reads the reply shape the testnet answered on the day they were
 * recorded — not that the testnet still answers that way.
 *
 * Read-only: these call `getLedgerEntries` and `simulateTransaction` only. No
 * key is loaded, nothing is signed, nothing is submitted.
 */

import { describe, expect, it } from "vitest";

import { LedgerReader } from "../src/index.js";

const LIVE = process.env["X402_LENS_LIVE"] === "1";

const ASSET = {
  code: "USDC",
  issuer: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
};

/** An account that holds no trustline for the asset above. */
const NO_TRUSTLINE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";

describe.runIf(LIVE)("testnet, read-only", () => {
  it("reads a live account and the asset balance in one pair of calls", async () => {
    const reader = new LedgerReader({ url: "", timeoutMs: 3000 });
    const startedAt = Date.now();
    const snapshot = await reader.readAccount({
      account: NO_TRUSTLINE,
      asset: ASSET,
      network: "stellar:testnet",
    });
    const elapsed = Date.now() - startedAt;
    expect(snapshot.exists).toBe(true);
    expect(snapshot.nativeBalance).not.toBeNull();
    // The recorded fixture says this account has no trustline; the live
    // testnet is expected to agree.
    expect(snapshot.trustlineExists).toBe(false);
    // The published budget is 500 ms warm. Report the measurement rather than
    // assert on a network we do not control.
    // eslint-disable-next-line no-console
    console.log(`live readAccount: ${elapsed} ms`);
  }, 30_000);
});
