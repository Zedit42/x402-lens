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
    // The explorer is a viewer: it reads a database and writes markup. It must
    // not be able to reach a signing path, an x402 runtime, the examples or a
    // second HTTP client, and it must not be able to build markup out of a
    // string that was not escaped — no `dangerouslySetInnerHTML`, no `innerHTML`.
    // BUILD_SPEC.md:194 states that as an acceptance criterion; the syntax rules
    // below enforce it without a React plugin, since this UI is a dependency-free
    // renderer rather than a React app.
    //
    // Amounts are stroop integer strings from the database to the screen, so no
    // numeric conversion is allowed in the source. The HTML-injection selectors
    // and the numeric-conversion selectors are in ONE list: two blocks declaring
    // the same rule would replace each other rather than add to each other.
    files: ["packages/explorer/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@x402/stellar",
              message: "packages/explorer is a viewer: it must not import a signing package.",
            },
            {
              name: "@x402/core",
              message: "packages/explorer must not import the x402 runtime.",
            },
            {
              name: "@stellar/stellar-sdk",
              message: "packages/explorer must not import the Stellar SDK: Keypair signs.",
            },
            {
              name: "@x402-lens/example-broken",
              message: "packages/explorer must not import examples/broken: it signs.",
            },
            { name: "undici", message: "packages/explorer makes no outbound request." },
            { name: "axios", message: "packages/explorer makes no outbound request." },
            { name: "node-fetch", message: "packages/explorer makes no outbound request." },
          ],
          patterns: [
            {
              group: ["@x402/*", "@stellar/*"],
              message: "packages/explorer must not import a signing or runtime package.",
            },
            {
              group: ["**/examples/*"],
              message: "packages/explorer must not import examples/broken: it signs.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: "dangerouslySetInnerHTML is banned in this repository (BUILD_SPEC.md:194).",
        },
        {
          selector: "Property[key.name='dangerouslySetInnerHTML']",
          message: "dangerouslySetInnerHTML is banned in this repository (BUILD_SPEC.md:194).",
        },
        {
          selector: "MemberExpression[property.name=/^(innerHTML|outerHTML)$/]",
          message: "Assigning HTML from a string is banned; use escapeHtml (BUILD_SPEC.md:194).",
        },
        {
          selector: "CallExpression[callee.property.name='insertAdjacentHTML']",
          message: "insertAdjacentHTML is banned; use escapeHtml (BUILD_SPEC.md:194).",
        },
        {
          selector: "CallExpression[callee.name='Number']",
          message: "No numeric conversion in the explorer: amounts stay stroop strings.",
        },
        {
          selector: "CallExpression[callee.name=/^parse(Int|Float)$/]",
          message: "No numeric conversion in the explorer: amounts stay stroop strings.",
        },
      ],
    },
  },
  {
    // The shared render package: strings only. It is the stylesheet, the stroop
    // formatter and the six-stage pipeline that both UIs draw from, so it must
    // carry no I/O, no signing path and no numeric conversion of an amount, the
    // same constraints the explorer itself is held to.
    files: ["packages/ui/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@x402/stellar",
              message: "packages/ui renders strings: it must not import a signing package.",
            },
            {
              name: "@x402/core",
              message: "packages/ui must not import the x402 runtime.",
            },
            {
              name: "@stellar/stellar-sdk",
              message: "packages/ui must not import the Stellar SDK: Keypair signs.",
            },
            {
              name: "@x402-lens/example-broken",
              message: "packages/ui must not import examples/broken: it signs.",
            },
            { name: "node:http", message: "packages/ui makes no outbound request." },
            { name: "node:https", message: "packages/ui makes no outbound request." },
            { name: "undici", message: "packages/ui makes no outbound request." },
            { name: "axios", message: "packages/ui makes no outbound request." },
            { name: "node-fetch", message: "packages/ui makes no outbound request." },
          ],
          patterns: [
            {
              group: ["@x402/*", "@stellar/*"],
              message: "packages/ui must not import a signing or runtime package.",
            },
            {
              group: ["**/examples/*"],
              message: "packages/ui must not import examples/broken: it signs.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: "dangerouslySetInnerHTML is banned in this repository (BUILD_SPEC.md:194).",
        },
        {
          selector: "Property[key.name='dangerouslySetInnerHTML']",
          message: "dangerouslySetInnerHTML is banned in this repository (BUILD_SPEC.md:194).",
        },
        {
          selector: "MemberExpression[property.name=/^(innerHTML|outerHTML)$/]",
          message: "Assigning HTML from a string is banned; use escapeHtml (BUILD_SPEC.md:194).",
        },
        {
          selector: "CallExpression[callee.property.name='insertAdjacentHTML']",
          message: "insertAdjacentHTML is banned; use escapeHtml (BUILD_SPEC.md:194).",
        },
        {
          selector: "CallExpression[callee.name='Number']",
          message: "No numeric conversion in the shared UI: amounts stay stroop strings.",
        },
        {
          selector: "CallExpression[callee.name=/^parse(Int|Float)$/]",
          message: "No numeric conversion in the shared UI: amounts stay stroop strings.",
        },
      ],
    },
  },
  {
    // The public web explorer is a static page that reads a transaction from
    // public Horizon and renders it. It reads; it never signs and never
    // submits, and it must not be able to build markup out of a string that
    // was not escaped, or turn an amount into a number.
    // `src` only: the build script and the tests are Node-side and legitimately
    // read the filesystem, and they never reach the bundle. They get their own
    // block below with only the signing/network import bans.
    files: ["apps/web/src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@x402/stellar",
              message: "apps/web is a viewer: it must not import a signing package.",
            },
            {
              name: "@x402/core",
              message: "apps/web must not import the x402 runtime.",
            },
            {
              name: "@stellar/stellar-sdk",
              message: "apps/web must not import the Stellar SDK: Keypair signs and it is heavy.",
            },
            {
              name: "@stellar/stellar-base",
              message: "apps/web must not import Stellar signing primitives.",
            },
            {
              name: "@x402-lens/example-broken",
              message: "apps/web must not import examples/broken: it signs.",
            },
            {
              name: "@x402-lens/mcp",
              message: "apps/web must not import the MCP surface.",
            },
            {
              name: "@x402-lens/store",
              message: "apps/web has no database: it reads a transaction from Horizon.",
            },
            { name: "node:http", message: "apps/web makes no request from node." },
            { name: "node:https", message: "apps/web makes no request from node." },
            { name: "node:net", message: "apps/web makes no request from node." },
            { name: "undici", message: "apps/web uses fetch, not a second HTTP client." },
            { name: "axios", message: "apps/web uses fetch, not a second HTTP client." },
            { name: "node-fetch", message: "apps/web uses fetch, not a second HTTP client." },
          ],
          patterns: [
            {
              group: ["@x402/*", "@stellar/*"],
              message: "apps/web must not import a signing or runtime package.",
            },
            {
              group: ["**/examples/*"],
              message: "apps/web must not import examples/broken: it signs.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: "dangerouslySetInnerHTML is banned in this repository (BUILD_SPEC.md:194).",
        },
        {
          selector: "Property[key.name='dangerouslySetInnerHTML']",
          message: "dangerouslySetInnerHTML is banned in this repository (BUILD_SPEC.md:194).",
        },
        {
          selector: "MemberExpression[property.name=/^(innerHTML|outerHTML)$/]",
          message: "Assigning HTML from a string is banned; use escapeHtml (BUILD_SPEC.md:194).",
        },
        {
          selector: "CallExpression[callee.property.name='insertAdjacentHTML']",
          message: "insertAdjacentHTML is banned; use escapeHtml (BUILD_SPEC.md:194).",
        },
        {
          selector: "CallExpression[callee.name='Number']",
          message: "No numeric conversion in apps/web: amounts stay stroop strings.",
        },
        {
          selector: "CallExpression[callee.name=/^parse(Int|Float)$/]",
          message: "No numeric conversion in apps/web: amounts stay stroop strings.",
        },
      ],
    },
  },
  {
    // The build script and the tests for apps/web run in Node: they read the
    // fixture files and write `dist/`. Filesystem and path modules are theirs to
    // use; what they must not do is pull a signing package or reach a network
    // from module scope, which is the same line the browser code holds to.
    files: [
      "apps/web/build.ts",
      "apps/web/serve.ts",
      "apps/web/test/**/*.ts",
      "apps/web/*.config.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@x402/stellar",
              message: "apps/web must not import a signing package.",
            },
            {
              name: "@x402/core",
              message: "apps/web must not import the x402 runtime.",
            },
            {
              name: "@stellar/stellar-sdk",
              message: "apps/web must not import the Stellar SDK: Keypair signs.",
            },
            {
              name: "@x402-lens/example-broken",
              message: "apps/web must not import examples/broken: it signs.",
            },
            { name: "undici", message: "apps/web uses fetch, not a second HTTP client." },
            { name: "axios", message: "apps/web uses fetch, not a second HTTP client." },
            { name: "node-fetch", message: "apps/web uses fetch, not a second HTTP client." },
          ],
          patterns: [
            {
              group: ["@x402/*", "@stellar/*"],
              message: "apps/web must not import a signing or runtime package.",
            },
            {
              group: ["**/examples/*"],
              message: "apps/web must not import examples/broken: it signs.",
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
