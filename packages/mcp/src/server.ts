/**
 * The MCP server: three tools, each with an input schema and an output schema.
 *
 * Registration shape follows `@modelcontextprotocol/sdk` 1.32.3's `registerTool`,
 * which validates a result against the tool's `outputSchema` and rejects a
 * handler that returns no `structuredContent` when one is declared
 * (`dist/esm/server/mcp.js:250-260`). That check is why every result here is an
 * object, never a string: the schema is the contract the SDK enforces.
 *
 * A seed refusal is the one result that is not a diagnosis, and it is returned
 * as `isError: true` with text that names only the field. The value is never in
 * the text, so the refusal cannot itself be the leak.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import type { Diagnosis } from "@x402-lens/core";

import {
  diagnoseInputSchema,
  submitInputSchema,
  submitOutputSchema,
  traceInputSchema,
  traceOutputSchema,
  diagnosisSchema,
} from "./schema.js";
import {
  diagnoseExchange,
  isSeedRefusal,
  readTrace,
  submitPayment,
  type SubmitInput,
  type DiagnoseInput,
  type TraceInput,
} from "./tools.js";
import type { SeedRefusal } from "./tools.js";
import { InMemoryTraceStore } from "./trace.js";
import type { TraceStore } from "./trace.js";

/** Options for building the server. */
export interface ServerOptions {
  /** Store to file attempts in. Defaults to a fresh in-memory store. */
  store?: TraceStore;
  /** Injected for tests; defaults to the platform fetch. */
  fetchImpl?: typeof fetch;
  /** Injected for tests; defaults to the platform clock. */
  now?: () => string;
}

/** The text an agent sees beside the structured content, and only beside it. */
function summaryText(diagnosis: Diagnosis): string {
  const cause = diagnosis.cause === null ? "no cause: the payment succeeded" : diagnosis.cause;
  return (
    `outcome=${diagnosis.outcome} cause=${cause} retryable=${String(diagnosis.retryable)} ` +
    `stage=${diagnosis.stage} trace=${diagnosis.traceId}\n` +
    diagnosis.condition
  );
}

/** The MCP result shape for a seed refusal: the field name, never the value. */
function refusalResult(refusal: SeedRefusal) {
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: `Refused: a Stellar secret seed was supplied in ${refusal.fields.join(", ")}. The value was discarded and is not stored or logged. Remove it from the input: this tool never holds a private key.`,
      },
    ],
  };
}

/**
 * Builds the x402-lens MCP server.
 *
 * @param options - Injectable dependencies, all optional.
 * @returns A server with x402_submit, x402_diagnose and x402_trace registered.
 */
export function buildServer(options: ServerOptions = {}): McpServer {
  const store = options.store ?? new InMemoryTraceStore();
  const context = {
    store,
    ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
    ...(options.now === undefined ? {} : { now: options.now }),
  };
  const server = new McpServer({ name: "x402-lens", version: "0.0.0" });

  server.registerTool(
    "x402_diagnose",
    {
      title: "Diagnose a captured x402 exchange",
      description:
        "Diagnose an x402 payment attempt that already happened. Returns a structured Diagnosis: stage, outcome (ok, failed or settlement_pending), cause from a closed set, retryable, and a plain-English condition. Branch on cause and retryable; do not parse the text. Never signs and never sends anything.",
      inputSchema: diagnoseInputSchema,
      outputSchema: diagnosisSchema,
    },
    async (args: unknown) => {
      const result = await diagnoseExchange(args as DiagnoseInput, context);
      if (isSeedRefusal(result)) {
        return refusalResult(result);
      }
      const diagnosis = result.structuredContent;
      return {
        content: [{ type: "text" as const, text: summaryText(diagnosis) }],
        structuredContent: diagnosis as unknown as Record<string, unknown>,
      };
    },
  );

  server.registerTool(
    "x402_submit",
    {
      title: "Forward a signed x402 payload and diagnose the reply",
      description:
        "Forward a payment payload that was signed OUTSIDE this server to a facilitator endpoint (verify or settle) and diagnose the reply. The lens never signs, never holds a key and never retries: one payload, one call, one Diagnosis. Returns the Diagnosis as structured content with the resource beside it.",
      inputSchema: submitInputSchema,
      outputSchema: submitOutputSchema,
    },
    async (args: unknown) => {
      const result = await submitPayment(args as SubmitInput, context);
      if (isSeedRefusal(result)) {
        return refusalResult(result);
      }
      const output = result.structuredContent;
      return {
        content: [{ type: "text" as const, text: summaryText(output) }],
        structuredContent: output as unknown as Record<string, unknown>,
      };
    },
  );

  server.registerTool(
    "x402_trace",
    {
      title: "Read every settlement attempt for one payment",
      description:
        "Fetch all attempts filed under one traceId, oldest first. One logical payment can settle more than once (a settle retry, a second verify), and every attempt shares one traceId, so this shows them as one payment with an attempt list.",
      inputSchema: traceInputSchema,
      outputSchema: traceOutputSchema,
    },
    (args: unknown) => {
      const trace = readTrace(args as TraceInput, context);
      return {
        content: [
          {
            type: "text" as const,
            text: `trace=${trace.traceId} attempts=${String(trace.attempts.length)}`,
          },
        ],
        structuredContent: trace as unknown as Record<string, unknown>,
      };
    },
  );

  return server;
}
