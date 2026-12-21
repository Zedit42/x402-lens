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
