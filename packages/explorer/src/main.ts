/**
 * The command: open the store read-only and serve the explorer on loopback.
 *
 * Usage: `pnpm -C packages/explorer start [path-to.sqlite] [port]`
 *
 * The default path is `records/examples-broken.sqlite`, which is where
 * `pnpm -C examples/broken demo` writes the three broken scenarios. The default
 * port is 4319. Both are overridable from the command line, and neither the host
 * nor anything about the binding is overridable: this server listens on
 * 127.0.0.1 or it does not start.
 */

import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { startExplorer } from "./server.js";
import { StoreReader } from "./store-reader.js";

const here = dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB = join(here, "..", "..", "..", "records", "examples-broken.sqlite");
const DEFAULT_PORT = 4319;

/** Parses a port argument, falling back to the default. */
function port(value: string | undefined): number {
  if (value === undefined) {
    return DEFAULT_PORT;
  }
  if (!/^[0-9]{1,5}$/.test(value)) {
    throw new Error(`not a port: ${value}`);
  }
  // Unary plus on a validated five-digit string. No money value is ever
  // coerced to a JavaScript number in this package: an amount stays a stroop
  // integer string from the database to the screen. A port is not money, and
  // it is the only value here that becomes a number.
  return +value;
}

const dbPath = resolve(process.argv[2] ?? DEFAULT_DB);
const reader = new StoreReader(dbPath);
const running = await startExplorer({ reader, port: port(process.argv[3]) });
process.stdout.write(`x402-lens explorer on ${running.url}\nreading ${dbPath} (read-only)\n`);
process.stdout.write("press ctrl-c to stop\n");

/** Stops the server and releases the database handle. */
function shutdown(): void {
  void running.close().then(() => {
    reader.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
