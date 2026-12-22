/**
 * The MCP walkthrough, recorded for the demo video.
 *
 * An MCP client connects to the lens's server over an in-memory transport and
 * calls `x402_diagnose` with the arranged ledger case. What the client gets back
 * is `structuredContent`, validated against the tool's declared output schema —
 * not a string it has to parse. Nothing here signs, submits or reads a key: the
 * exchange is a recorded fixture.
 *
 * Run: `pnpm -C demo mcp`
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { buildServer } from "@x402-lens/mcp";
import { exchangeFromFixture, readFixture } from "../examples/broken/src/fixtures.js";

const fixture = readFixture("ledger-success-facilitator-failed");
const exchange = exchangeFromFixture(fixture);

const server = buildServer({ now: () => new Date().toISOString() });
const client = new Client({ name: "demo-agent", version: "0.0.0" });
const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

const listed = await client.listTools();
process.stdout.write(`tools: ${listed.tools.map((tool) => tool.name).join(", ")}\n\n`);

process.stdout.write("calling x402_diagnose with the ledger case\n");
const result = await client.callTool({
  name: "x402_diagnose",
  arguments: {
    requirements: exchange.requirements,
    http: exchange.http,
    facilitator: exchange.facilitator,
    resolution: exchange.resolution,
  },
});

const content = result.structuredContent as Record<string, unknown> | undefined;
if (content === undefined) {
  throw new Error("expected structuredContent");
}

process.stdout.write("\nstructuredContent:\n");
process.stdout.write(`  outcome      ${String(content["outcome"])}\n`);
process.stdout.write(`  cause        ${String(content["cause"])}\n`);
process.stdout.write(`  retryable    ${String(content["retryable"])}\n`);
process.stdout.write(`  stage        ${String(content["stage"])}\n`);
const evidence = content["evidence"] as Record<string, unknown>;
process.stdout.write(`  contradiction ${String(evidence["facilitatorContradictedLedger"])}\n`);
process.stdout.write(`  facilitatorReason ${String(evidence["facilitatorReason"])}\n`);
process.stdout.write(`\ncondition:\n  ${String(content["condition"])}\n`);

const texts = ((result.content ?? []) as Array<{ type: string; text?: string }>)
  .map((block) => block.text ?? "")
  .join("\n");
process.stdout.write(`\ntext block (beside the structured content):\n  ${texts.split("\n")[0]}\n`);

await client.close();
await server.close();
