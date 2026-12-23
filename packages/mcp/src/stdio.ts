/**
 * The stdio entry point: the same three tools, on stdin and stdout.
 *
 * `buildServer()` builds the server; this file only chooses the transport and
 * the store. The store is an in-memory one unless `X402_LENS_DB` names a SQLite
 * file, in which case attempts survive the process and `x402_trace` can read
 * what an earlier run filed.
 *
 * Nothing is written to stdout except protocol messages: a stray line on stdout
 * would be a malformed JSON-RPC frame, so the startup line goes to stderr.
 */

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { SqliteTraceStore } from "@x402-lens/store";

import { buildServer } from "./server.js";
import { InMemoryTraceStore } from "./trace.js";

const dbPath = process.env["X402_LENS_DB"] ?? "";

const store = dbPath === "" ? new InMemoryTraceStore() : new SqliteTraceStore({ path: dbPath });

const server = buildServer({ store });
await server.connect(new StdioServerTransport());

process.stderr.write(
  `x402-lens MCP server on stdio (store: ${dbPath === "" ? "in-memory" : dbPath})\n`,
);
