/**
 * The two native asset contract ids the web page names from memory.
 *
 * `apps/web/src/assets.ts` carries them as constants so the page can label an
 * XLM payment without a network call. This test is the offline check that those
 * constants are the protocol's own: the SDK derives the same two strings from
 * `Asset.native()` and the network passphrase.
 */

import { Asset, Networks } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

describe("the native asset contract ids", () => {
  it("match the constants the public page carries", () => {
    expect(Asset.native().contractId(Networks.TESTNET)).toBe(
      "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    );
    expect(Asset.native().contractId(Networks.PUBLIC)).toBe(
      "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA",
    );
  });
});
