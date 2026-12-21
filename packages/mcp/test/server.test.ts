import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { buildServer, InMemoryTraceStore, deriveTraceId, paymentDigestOf } from "../src/index.js";
import { buildSeed } from "./helpers/seed.js";
import {
  PAYMENT_PAYLOAD,
  PAYMENT_REQUIREMENTS,
  PARSED_REQUIREMENTS,
  jsonReply,
  mockFacilitator,
  pendingReply,
  settledReply,
} from "./helpers/mock-facilitator.js";

/** A connected client/server pair over the in-memory transport. */
async function connected(options: Parameters<typeof buildServer>[0] = {}) {
  const server = buildServer({ now: () => "2026-12-22T10:00:00.000Z", ...options });
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return { client, server };
}

/** Extracts structured content from a tool result, or throws. */
function structured(result: Awaited<ReturnType<Client["callTool"]>>): Record<string, unknown> {
  const content = result.structuredContent;
  if (content === undefined) {
    throw new Error("expected structuredContent");
  }
  return content as Record<string, unknown>;
}

describe("the MCP surface", () => {
  it("registers exactly three tools, and no x402_pay", async () => {
    const { client } = await connected();
    const listed = await client.listTools();
    const names = listed.tools.map((tool) => tool.name).sort();
    expect(names).toEqual(["x402_diagnose", "x402_submit", "x402_trace"]);
    expect(names).not.toContain("x402_pay");
  });

  it("every tool declares both an input and an output schema", async () => {
    const { client } = await connected();
    const listed = await client.listTools();
    for (const tool of listed.tools) {
      expect(tool.inputSchema).toBeDefined();
      expect(tool.outputSchema).toBeDefined();
    }
  });
});

describe("x402_diagnose over MCP", () => {
  it("returns the diagnosis as structured content, not as a string", async () => {
    const { client } = await connected();
    const result = await client.callTool({
      name: "x402_diagnose",
      arguments: {
        requirements: PARSED_REQUIREMENTS,
        facilitator: {
          kind: "settle_response",
          success: false,
          invalidReason: null,
          errorReason: "settle_exact_stellar_transaction_failed",
          errorMessage: null,
          transaction: "f".repeat(64),
          payer: PARSED_REQUIREMENTS.payer,
          network: "stellar:testnet",
          extra: null,
          httpStatus: 200,
        },
      },
    });
    const output = structured(result);
    expect(output["outcome"]).toBe("settlement_pending");
    expect(output["cause"]).toBe("settlement_pending");
    expect(output["retryable"]).toBe(false);
    expect(typeof output["condition"]).toBe("string");
    expect(typeof output["evidence"]).toBe("object");
    // No content block is a stringified diagnosis.
    const texts = (result.content as Array<{ type: string; text?: string }>)
      .filter((block) => block.type === "text")
      .map((block) => block.text ?? "");
    expect(texts.every((text) => !text.trim().startsWith("{"))).toBe(true);
  });

  it("refuses a seed and puts the value in no block of the result", async () => {
    const { client } = await connected();
    const seed = buildSeed(9);
    const result = await client.callTool({
      name: "x402_diagnose",
      arguments: {
        clientException: { name: "Error", message: seed, account: null, asset: null, cause: null },
      },
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain(seed);
    const texts = (result.content as Array<{ text?: string }>).map((block) => block.text ?? "");
    expect(texts.join(" ")).toContain("clientException.message");
  });
});

describe("x402_submit over MCP", () => {
  it("returns the Diagnosis flat with the resource beside it", async () => {
    const transport = mockFacilitator({ settle: () => settledReply() });
    const { client } = await connected({ fetchImpl: transport.fetch });
    const result = await client.callTool({
      name: "x402_submit",
      arguments: {
        facilitatorUrl: "https://facilitator.invalid",
        network: "stellar:testnet",
        endpoint: "settle",
        paymentPayload: PAYMENT_PAYLOAD,
        paymentRequirements: PAYMENT_REQUIREMENTS,
        requirements: PARSED_REQUIREMENTS,
        resource: { status: 200, contentType: "application/json", body: '{"ok":true}' },
      },
    });
    const output = structured(result);
    expect(output["outcome"]).toBe("ok");
    expect(output["cause"]).toBeNull();
    expect(output["resource"]).toEqual({
      status: 200,
      contentType: "application/json",
      body: '{"ok":true}',
    });
    expect(transport.counts).toEqual({ settle: 1 });
  });

  it("a pending settlement over MCP is never retryable", async () => {
    const transport = mockFacilitator({ settle: () => pendingReply() });
    const { client } = await connected({ fetchImpl: transport.fetch });
    const result = await client.callTool({
      name: "x402_submit",
      arguments: {
        facilitatorUrl: "https://facilitator.invalid",
        network: "stellar:testnet",
        endpoint: "settle",
        paymentPayload: PAYMENT_PAYLOAD,
        paymentRequirements: PAYMENT_REQUIREMENTS,
        requirements: PARSED_REQUIREMENTS,
      },
    });
    const output = structured(result);
    expect(output["outcome"]).toBe("settlement_pending");
    expect(output["retryable"]).toBe(false);
  });
});

describe("x402_trace over MCP", () => {
  it("returns both attempts of one payment after two submits", async () => {
    const transport = mockFacilitator({
      settle: () =>
        jsonReply({ success: false, errorReason: "unexpected_settle_error", transaction: "" }),
    });
    const store = new InMemoryTraceStore();
    const { client } = await connected({ fetchImpl: transport.fetch, store });
    const args = {
      facilitatorUrl: "https://facilitator.invalid",
      network: "stellar:testnet",
      endpoint: "settle",
      paymentPayload: PAYMENT_PAYLOAD,
      paymentRequirements: PAYMENT_REQUIREMENTS,
      requirements: PARSED_REQUIREMENTS,
    };
    const first = structured(await client.callTool({ name: "x402_submit", arguments: args }));
    await client.callTool({ name: "x402_submit", arguments: args });
    const trace = structured(
      await client.callTool({
        name: "x402_trace",
        arguments: { traceId: first["traceId"] },
      }),
    );
    expect(trace["traceId"]).toBe(
      deriveTraceId({
        network: PARSED_REQUIREMENTS.network,
        payer: PARSED_REQUIREMENTS.payer,
        payee: PARSED_REQUIREMENTS.payTo,
        asset: PARSED_REQUIREMENTS.asset,
        amount: PARSED_REQUIREMENTS.amount,
        paymentDigest: paymentDigestOf(PAYMENT_PAYLOAD.payload.transaction),
      }),
    );
    const attempts = trace["attempts"] as Array<{ sequence: number; diagnosis: unknown }>;
    expect(attempts).toHaveLength(2);
    expect(attempts.map((attempt) => attempt.sequence)).toEqual([1, 2]);
  });
});
