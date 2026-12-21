import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/coverage/**",
      "scripts/**",
      "eslint.config.js",
      "**/*.config.ts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    // The engine is a library: no network, no Stellar SDK, no x402 runtime code.
    // A type-only import is not expressible through no-restricted-imports, so
    // anything from these modules is refused outright; core carries the SDK's
    // shapes as copied constants instead (see packages/core/src/types.ts).
    files: ["packages/core/src/**/*.ts", "packages/core/test/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "node:http", message: "packages/core must not do I/O." },
            { name: "node:https", message: "packages/core must not do I/O." },
            { name: "node:net", message: "packages/core must not do I/O." },
            { name: "node:dgram", message: "packages/core must not do I/O." },
            { name: "http", message: "packages/core must not do I/O." },
            { name: "https", message: "packages/core must not do I/O." },
            { name: "net", message: "packages/core must not do I/O." },
            { name: "undici", message: "packages/core must not do I/O." },
            { name: "axios", message: "packages/core must not do I/O." },
            { name: "node-fetch", message: "packages/core must not do I/O." },
            {
              name: "@stellar/stellar-sdk",
              message: "packages/core must not depend on the Stellar SDK.",
            },
            {
              name: "@stellar/stellar-base",
              message: "packages/core must not depend on the Stellar SDK.",
            },
          ],
          patterns: [
            {
              group: ["@x402/*"],
              message:
                "packages/core must not import @x402 at runtime; SDK shapes are copied constants.",
            },
          ],
        },
      ],
    },
  },
  {
    // The MCP surface forwards payloads that were signed elsewhere. It must not
    // be able to sign anything itself, so every signing path is refused: the
    // x402 runtime, the Stellar SDK's Keypair, and node's signing primitives.
    files: ["packages/mcp/src/**/*.ts", "packages/mcp/test/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@x402/stellar",
              message:
                "packages/mcp must not import the x402 client: it signs. Forward the payload.",
            },
            {
              name: "@x402/stellar/exact/client",
              message: "packages/mcp must not import the x402 client: it signs.",
            },
            {
              name: "@x402/stellar/exact/facilitator",
              message: "packages/mcp must not import a facilitator package.",
            },
            {
              name: "@x402/core",
              message: "packages/mcp must not import the x402 runtime.",
            },
            {
              name: "@stellar/stellar-sdk",
              message:
                "packages/mcp must not import the Stellar SDK: Keypair is a signing primitive.",
            },
            {
              name: "@stellar/stellar-base",
              message: "packages/mcp must not import Stellar signing primitives.",
            },
            {
              name: "node:crypto",
              importNames: ["createSign", "createHmac", "createPrivateKey", "createVerify"],
              message:
                "packages/mcp may hash and generate ids, but must not reach a signing primitive.",
            },
            {
              name: "crypto",
              importNames: ["createSign", "createHmac", "createPrivateKey", "createVerify"],
              message:
                "packages/mcp may hash and generate ids, but must not reach a signing primitive.",
            },
          ],
          patterns: [
            {
              group: ["@x402/stellar/*", "@stellar/*"],
              message: "packages/mcp must not import a signing package.",
            },
          ],
        },
      ],
    },
  },
  {
    // The store writes to disk and nothing else: no network, no signing.
    files: ["packages/store/src/**/*.ts", "packages/store/test/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "node:http", message: "packages/store must not do network I/O." },
            { name: "node:https", message: "packages/store must not do network I/O." },
            { name: "node:net", message: "packages/store must not do network I/O." },
            { name: "undici", message: "packages/store must not do network I/O." },
            { name: "axios", message: "packages/store must not do network I/O." },
            { name: "node-fetch", message: "packages/store must not do network I/O." },
            {
              name: "@x402/stellar",
              message: "packages/store must not import the x402 client: it signs.",
            },
            {
              name: "@stellar/stellar-sdk",
              message: "packages/store must not import the Stellar SDK: Keypair signs.",
            },
          ],
          patterns: [
            {
              group: ["@x402/*"],
              message: "packages/store must not import the x402 runtime.",
            },
            {
              group: ["@stellar/*"],
              message: "packages/store must not import Stellar signing primitives.",
            },
          ],
        },
      ],
    },
  },

  {
    // Nothing under packages/ may import the examples. The examples can sign —
    // they are the only place in the repo that can — and a signing path that
    // reaches the engine, the probes, the MCP surface or the store would break
    // the read-only constraint (§3) at the one point it is not negotiable.
    //
    // Spelled with the typescript-eslint rule rather than the base one so this
    // block adds to the per-package import bans above instead of replacing
    // them: the two rule names are independent, so both lists apply.
    files: [
      "packages/core/**/*.ts",
      "packages/probes/**/*.ts",
      "packages/mcp/**/*.ts",
      "packages/store/**/*.ts",
    ],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@x402-lens/example-broken", "@x402-lens/example-broken/*", "**/examples/*"],
              message:
                "packages must not import examples/broken: it is the only signing code in the repo.",
            },
          ],
        },
      ],
    },
  },
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/require-await": "error",
      "@typescript-eslint/no-floating-promises": "error",
      "no-console": "error",
    },
  },
);
