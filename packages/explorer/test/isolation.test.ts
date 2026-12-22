/**
 * Source-level guards for the explorer.
 *
 * These are the claims a reviewer would otherwise have to take on trust, checked
 * mechanically: the renderer never injects markup, the reader never writes, no
 * amount is ever turned into a number, and no signing primitive is reachable
 * from here. They are cheap and they fail loudly if someone edits around them.
 */

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const SRC = join(here, "..", "src");
/**
 * The shared renderer this package now delegates to.
 *
 * The formatting, the six-stage pipeline and the markup shell live in
 * `@x402-lens/ui` so the public web explorer renders the same picture. The
 * guarantees below are about what the explorer SHOWS, so the scan covers the
 * shared package's source too: a `Number()` or an `innerHTML` moved there would
 * still reach the page.
 */
const SHARED = join(here, "..", "..", "ui", "src");

/** Every source file in the package and its shared renderer, concatenated. */
function allSource(): string {
  return [SRC, SHARED]
    .flatMap((dir) =>
      readdirSync(dir)
        .filter((name) => name.endsWith(".ts"))
        .sort()
        .map((name) => readFileSync(join(dir, name), "utf8")),
    )
    .join("\n");
}

/** Just the code, with line and block comments removed, so prose is not matched. */
function code(): string {
  return allSource()
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^[ \t]*\/\/.*$/gm, "")
    .replace(/\/\/.*$/gm, "");
}

describe("the explorer never injects markup", () => {
  it("has no dangerouslySetInnerHTML and no innerHTML", () => {
    const source = code();
    expect(source).not.toContain("dangerouslySetInnerHTML");
    expect(source).not.toContain("innerHTML");
    expect(source).not.toContain("outerHTML");
    expect(source).not.toContain("insertAdjacentHTML");
  });
});

describe("the explorer never writes to the store", () => {
  it("carries no INSERT, UPDATE or DELETE statement", () => {
    const source = code().toUpperCase();
    expect(source).not.toContain("INSERT INTO");
    expect(source).not.toContain("UPDATE ");
    expect(source).not.toContain("DELETE FROM");
    expect(source).not.toContain("DROP TABLE");
  });

  it("opens the database readonly and requires the file to exist", () => {
    const source = allSource();
    expect(source).toContain("readonly: true");
    expect(source).toContain("fileMustExist: true");
  });
});

describe("the explorer never turns an amount into a number", () => {
  it("uses no Number(), parseInt or parseFloat", () => {
    const source = code();
    expect(source).not.toMatch(/Number\s*\(/);
    expect(source).not.toMatch(/parseInt\s*\(/);
    expect(source).not.toMatch(/parseFloat\s*\(/);
  });

  it("formats stroops with string arithmetic", () => {
    const source = allSource();
    expect(source).toContain("STROOP_DECIMALS = 7");
    expect(source).toContain("padStart(STROOP_DECIMALS");
  });
});

describe("the explorer never renders a raw payload or a secret", () => {
  it("names no payload field and no signing primitive", () => {
    const source = code();
    for (const banned of [
      "paymentPayload",
      "X-PAYMENT",
      "Keypair",
      "fromSecret",
      "signAuthEntry",
      "sendTransaction",
      "submitTransaction",
    ]) {
      expect(source).not.toContain(banned);
    }
  });

  it("renders the payment digest and never the transaction XDR", () => {
    const source = allSource();
    expect(source).toContain("paymentDigest");
    expect(source).not.toMatch(/\bXdrString\b/);
  });
});

describe("the explorer never calls out", () => {
  it("imports no HTTP client and no SDK", () => {
    const source = allSource();
    expect(source).not.toContain("undici");
    expect(source).not.toContain("axios");
    expect(source).not.toContain("node-fetch");
    expect(source).not.toContain("@x402/");
    expect(source).not.toContain("@stellar/");
  });

  it("builds exactly one outbound URL shape, and only for a transaction hash", () => {
    const source = allSource();
    const urls = source.match(/https:\/\/[^"`'\s]+/g) ?? [];
    expect(urls).toEqual([
      "https://stellar.expert/explorer/${explorerNetworkPath(network)}/tx/${hash}",
    ]);
  });
});
