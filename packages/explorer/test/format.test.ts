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

describe("escapeHtml", () => {
  it("escapes the five characters that carry meaning in markup", () => {
    expect(escapeHtml(`<script>alert("x")</script> & 'y'`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;",
    );
  });
});

describe("formatStroops", () => {
  it("renders one stroop as a seven-decimal string, never as a number", () => {
    expect(formatStroops("1")).toBe("0.0000001");
    expect(formatStroops("0")).toBe("0.0000000");
  });

  it("renders the largest seven-decimal value below one whole unit", () => {
    expect(formatStroops("9999999")).toBe("0.9999999");
    expect(formatStroops("10000000")).toBe("1.0000000");
  });

  it("keeps every digit above 2^53, where a float would round", () => {
    // 9007199254740993 is 2^53 + 1: Number would give 9007199254740992.
    expect(formatStroops("9007199254740993")).toBe("900719925.4740993");
    expect(formatStroops("123456789012345678901234567890")).toBe("12345678901234567890123.4567890");
  });

  it("handles a negative amount and a null", () => {
    expect(formatStroops("-10000000")).toBe("-1.0000000");
    expect(formatStroops(null)).toBe("—");
  });

  it("returns a non-numeric value unchanged rather than guessing at it", () => {
    expect(formatStroops("1e5")).toBe("1e5");
    expect(formatStroops("12.5")).toBe("12.5");
  });
});

describe("explorerTxUrl", () => {
  it("produces no link when there is no hash", () => {
    expect(explorerTxUrl(null, "stellar:testnet")).toBeNull();
  });

  it("produces no link when the network is unknown", () => {
    expect(explorerTxUrl(SAMPLE_HASH, null)).toBeNull();
  });

  it("produces no link for a value that is not a 64-character hex hash", () => {
    expect(explorerTxUrl("deadbeef", "stellar:testnet")).toBeNull();
    expect(explorerTxUrl("z".repeat(64), "stellar:testnet")).toBeNull();
  });

  it("produces the testnet link for a testnet hash", () => {
    expect(explorerTxUrl(SAMPLE_HASH, "stellar:testnet")).toBe(
      `https://stellar.expert/explorer/testnet/tx/${SAMPLE_HASH}`,
    );
  });

  it("produces the public link for a pubnet hash", () => {
    expect(explorerTxUrl(SAMPLE_HASH, "stellar:pubnet")).toBe(
      `https://stellar.expert/explorer/public/tx/${SAMPLE_HASH}`,
    );
  });

  it("maps CAIP-2 network ids the way core does", () => {
    expect(explorerNetworkPath("stellar:testnet")).toBe("testnet");
    expect(explorerNetworkPath("stellar:pubnet")).toBe("public");
    expect(explorerNetworkPath("stellar:public")).toBe("public");
    expect(explorerNetworkPath(null)).toBe("testnet");
  });
});

describe("isHexHash", () => {
  it("accepts 64 hex characters and rejects anything else", () => {
    expect(isHexHash(SAMPLE_HASH)).toBe(true);
    expect(isHexHash(SAMPLE_HASH.slice(1))).toBe(false);
    expect(isHexHash(`${SAMPLE_HASH}0`)).toBe(false);
  });
});

describe("clipEvidence", () => {
  it("leaves a short string alone and marks a long one as truncated", () => {
    expect(clipEvidence("short")).toBe("short");
    const long = "x".repeat(600);
    const clipped = clipEvidence(long);
    expect(clipped.length).toBeLessThan(long.length);
    expect(clipped).toContain("truncated, 600 characters");
  });
});
