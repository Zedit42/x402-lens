/**
 * The explorer's formatting is the shared package's formatting.
 *
 * These assertions run against `@x402-lens/ui` through the explorer's own
 * re-export, so the explorer keeps proving that what it renders is the shared
 * behaviour and not a copy of it.
 */

import { describe, expect, it } from "vitest";

import {
  clipEvidence,
  escapeHtml,
  explorerNetworkPath,
  explorerTxUrl,
  formatStroops,
  isHexHash,
} from "../src/format.js";
import { SAMPLE_HASH } from "./helpers/diagnosis.js";

describe("the explorer re-exports the shared formatting", () => {
  it("is the same function object the ui package exports", async () => {
    const ui = await import("@x402-lens/ui");
    expect(escapeHtml).toBe(ui.escapeHtml);
    expect(formatStroops).toBe(ui.formatStroops);
    expect(explorerTxUrl).toBe(ui.explorerTxUrl);
    expect(clipEvidence).toBe(ui.clipEvidence);
    expect(isHexHash).toBe(ui.isHexHash);
    expect(explorerNetworkPath).toBe(ui.explorerNetworkPath);
  });

  it("still formats stroops and links the way the explorer always did", () => {
    expect(formatStroops("1")).toBe("0.0000001");
    expect(formatStroops("9007199254740993")).toBe("900719925.4740993");
    expect(explorerTxUrl(SAMPLE_HASH, "stellar:testnet")).toBe(
      `https://stellar.expert/explorer/testnet/tx/${SAMPLE_HASH}`,
    );
    expect(explorerTxUrl(null, "stellar:testnet")).toBeNull();
    expect(escapeHtml("<b>")).toBe("&lt;b&gt;");
  });
});
