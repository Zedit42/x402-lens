/**
 * Serves the built site on loopback, for local use and for the e2e run.
 *
 * Not a deployment target: Vercel serves `dist/` as static files, and its
 * `vercel.json` carries the same headers and the same `/tx/<hash>` rewrite this
 * server does. What this is for is looking at the page (and letting Playwright
 * look at it) without a network.
 *
 * It binds `127.0.0.1` only, with no flag to change that. It writes nothing and
 * reads nothing but `dist/`.
 */

import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DIST = join(HERE, "dist");

/** The loopback address, and the only one this server ever binds. */
const HOST = "127.0.0.1";

/** The port, when the caller did not name one. */
const DEFAULT_PORT = 4399;

/** Content types for the three files the build produces. */
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

/** Resolves a request path to a file inside `dist`, or null. */
function resolve(pathname: string): string | null {
  const clean = decodeURIComponent(pathname.split("?")[0] ?? "/");
  // The page routes `/tx/<hash>`; everything that is not a file is index.html,
  // which is what the `rewrites` entry in vercel.json does in production.
  const candidates =
    clean === "/" || /^\/tx\/[^/]+\/?$/u.test(clean)
      ? ["index.html"]
      : [normalize(clean).replace(/^\/+/u, ""), "404.html"];
  for (const candidate of candidates) {
    const file = join(DIST, candidate);
    if (file.startsWith(DIST) && existsSync(file)) {
      return file;
    }
  }
  return null;
}

const port = Number(process.env["PORT"] ?? DEFAULT_PORT);
const server = createServer((request, response) => {
  const file = resolve(request.url ?? "/");
  if (file === null) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("not found");
    return;
  }
  const extension = file.slice(file.lastIndexOf("."));
  response.writeHead(request.url?.includes("/tx/") === true ? 200 : 200, {
    "content-type": TYPES[extension] ?? "application/octet-stream",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  response.end(request.method === "HEAD" ? undefined : readFileSync(file));
});

server.listen(port, HOST, () => {
  process.stdout.write(`web explorer on http://${HOST}:${String(port)}/\n`);
});
