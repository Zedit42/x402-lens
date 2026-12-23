/**
 * The stdio entry point, exercised the way an agent would use it.
 *
 * `AGENTS.md` tells a reader to launch `pnpm -s -C packages/mcp serve`, so this
 * test launches exactly that command over a real child process and asserts the
 * three tools answer. A transport that never starts would otherwise only be
 * discovered by whoever copied the config block.
 */

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { describe, expect, it } from "vitest";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("the stdio entry point", () => {
  it("answers listTools with the three tools over a child process", async () => {
    const transport = new StdioClientTransport({
      command: "pnpm",
      args: ["-s", "exec", "tsx", "src/stdio.ts"],
      cwd: PACKAGE,
      stderr: "ignore",
    });
    const client = new Client({ name: "stdio-test", version: "0.0.0" });
    await client.connect(transport);
    try {
      const listed = await client.listTools();
      expect(listed.tools.map((tool) => tool.name).sort()).toEqual([
        "x402_diagnose",
        "x402_submit",
        "x402_trace",
      ]);
      const diagnosed = await client.callTool({ name: "x402_diagnose", arguments: {} });
      expect(diagnosed.structuredContent).toBeDefined();
      expect(Object.keys(diagnosed.structuredContent ?? {})).toContain("retryable");
    } finally {
      await client.close();
    }
  }, 60_000);
});
