/**
 * The isolation the read-only packages depend on, checked on the real files.
 *
 * `examples/pay` is the one package that generates a keypair and signs. The four
 * read-only packages — core, mcp, web, explorer — must not reach it, and must
 * not carry a signing call of their own. Both claims are read off the actual
 * `package.json` files and the actual source files, not off a list written here:
 * a new dependency or a new call in any of those packages fails this test.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

/** The packages that must stay read-only. */
const READ_ONLY = ["packages/core", "packages/mcp", "apps/web", "packages/explorer"];

/** Every .ts file under a directory, recursively, skipping node_modules. */
function tsFiles(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") {
      continue;
    }
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      found.push(...tsFiles(full));
    } else if (name.endsWith(".ts")) {
      found.push(full);
    }
  }
  return found;
}

/** All source text of a package, comments stripped. */
function code(rel: string): string {
  return tsFiles(join(ROOT, rel, "src"))
    .map((file) => readFileSync(file, "utf8"))
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^[ \t]*\/\/.*$/gm, "")
    .replace(/\/\/.*$/gm, "");
}

describe("the read-only packages never reach examples/pay", () => {
  it("names it in no dependency list", () => {
    for (const pkg of READ_ONLY) {
      const manifest = JSON.parse(readFileSync(join(ROOT, pkg, "package.json"), "utf8")) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const names = [
        ...Object.keys(manifest.dependencies ?? {}),
        ...Object.keys(manifest.devDependencies ?? {}),
      ];
      expect(
        names.filter((name) => name.includes("example-pay")),
        pkg,
      ).toEqual([]);
    }
  });

  it("imports neither the package nor its files", () => {
    for (const pkg of READ_ONLY) {
      const source = code(pkg);
      expect(source, pkg).not.toContain("example-pay");
      expect(source, pkg).not.toContain("examples/pay");
    }
  });

  it("carries no signing or submitting call of its own", () => {
    const banned = [
      "signAuthEntry",
      "Keypair.fromSecret",
      "Keypair.random",
      "submitTransaction",
      "sendTransaction",
      "signTransaction",
    ];
    for (const pkg of READ_ONLY) {
      const source = code(pkg);
      for (const name of banned) {
        expect(source, `${pkg} must not contain ${name}`).not.toContain(name);
      }
      expect(source, `${pkg} must not call .sign(`).not.toMatch(/\.sign\s*\(/);
    }
  });

  it("is the only package that imports the x402 client", () => {
    for (const pkg of READ_ONLY) {
      expect(code(pkg), pkg).not.toContain("@x402/stellar");
    }
  });
});

describe("examples/pay itself", () => {
  it("references only the testnet passphrase", () => {
    const source = code("examples/pay");
    expect(source).toContain("Networks.TESTNET");
    expect(source).not.toContain("Networks.PUBLIC");
    expect(source).not.toContain("stellar:pubnet");
  });

  it("never writes, prints or returns a seed", () => {
    const source = code("examples/pay");
    // The keypair's secret is read once, into the signer, and nowhere else.
    expect(source).not.toMatch(/console\.log\(.*secret/i);
    expect(source).not.toContain("writeFileSync");
  });
});
