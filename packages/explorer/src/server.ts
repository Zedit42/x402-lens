/**
 * The HTTP surface: two routes over one read-only store.
 *
 * The listener binds to `127.0.0.1` — never a wildcard address, never a hostname
 * that resolves to more than loopback. BUILD_SPEC.md:198 says the explorer binds to
 * localhost by default and that exposing it publicly must be an explicit flag;
 * this build has no such flag at all, so there is nothing to expose by accident.
 * `bindHost()` returns the only host this server will ever use.
 *
 * There is no form, no POST rule and no cookie: the server answers GET and HEAD
 * and refuses everything else, because the store is read-only here and this
 * avoids carrying the very verb that could change it.
 */

import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";

import type { Diagnosis, Outcome } from "@x402-lens/core";

import { renderList, renderNotFound, renderTrace } from "./html.js";
import type { StoreReader } from "./store-reader.js";

/** The only address this server binds to. */
export const LOOPBACK_HOST = "127.0.0.1";

/** The address the server binds to, exposed so a test can assert it. */
export function bindHost(): string {
  return LOOPBACK_HOST;
}

/** The outcome filter a request asked for, or null when it asked for all. */
function outcomeFilter(url: URL): Outcome | null {
  const value = url.searchParams.get("outcome");
  if (value === "ok" || value === "failed" || value === "settlement_pending") {
    return value;
  }
  return null;
}

/** Writes a complete response with the headers every page carries. */
function respond(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    "content-length": Buffer.byteLength(body, "utf8"),
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
  });
  res.end(body);
}

/** A minimal dependency-free body reader: the explorer serves nothing else. */
function handle(reader: StoreReader): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    const method = req.method ?? "GET";
    if (method !== "GET" && method !== "HEAD") {
      res.writeHead(405, { allow: "GET, HEAD", "content-type": "text/plain; charset=utf-8" });
      res.end("method not allowed\n");
      return;
    }
    const url = new URL(req.url ?? "/", `http://${LOOPBACK_HOST}`);
    const path = url.pathname;

    if (path === "/") {
      const filter: Outcome | null = outcomeFilter(url);
      respond(res, 200, renderList(reader.list(filter), filter));
      return;
    }

    if (path.startsWith("/trace/")) {
      const traceId = decodeURIComponent(path.slice("/trace/".length));
      const trace = reader.trace(traceId);
      if (trace === null) {
        respond(res, 404, renderNotFound(`No trace is stored under ${traceId}.`));
        return;
      }
      respond(res, 200, renderTrace(trace.traceId, trace.attempts));
      return;
    }

    respond(res, 404, renderNotFound(`${path} is not a route.`));
  };
}

/** Options for starting the explorer. */
export interface ExplorerServerOptions {
  /** The read-only store reader the routes read from. */
  reader: StoreReader;
  /** Port to listen on. 0 picks a free one, which is what tests use. */
  port?: number;
}

/** A running explorer server. */
export interface RunningExplorer {
  /** The URL the server is reachable on, on loopback. */
  url: string;
  /** The address actually bound, as reported by the socket. */
  address: string;
  /** The port actually bound. */
  port: number;
  /** Stops the server and releases the port. */
  close(): Promise<void>;
}

/**
 * Starts the explorer on loopback.
 *
 * @returns The running server and the address it actually bound, which is read
 * back from the socket so the bound address is observed rather than assumed.
 */
export async function startExplorer(options: ExplorerServerOptions): Promise<RunningExplorer> {
  const server: Server = createServer(handle(options.reader));
  const port = options.port ?? 0;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, LOOPBACK_HOST, () => {
      resolve();
    });
  });
  const info = server.address();
  const boundPort = typeof info === "object" && info !== null ? info.port : port;
  const boundAddress = typeof info === "object" && info !== null ? info.address : LOOPBACK_HOST;
  return {
    url: `http://${LOOPBACK_HOST}:${String(boundPort)}/`,
    address: boundAddress,
    port: boundPort,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) {
            reject(err);
            return;
          }
          resolve();
        });
      }),
  };
}

/** The set of outcomes the explorer can filter on, for a type-level check. */
export const FILTERABLE_OUTCOMES: readonly Outcome[] = ["ok", "failed", "settlement_pending"];

/** A diagnosis-shaped value used only to type-check the list filter. */
export type FilteredOutcome = Diagnosis["outcome"];
