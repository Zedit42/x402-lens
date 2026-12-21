/**
 * Capturing the three scenarios into `fixtures/*.json`.
 *
 * What is real and what is arranged:
 *
 *  - `missing-trustline` and `insufficient-balance` are **real testnet
 *    failures**. `@x402/stellar`'s client builds the unsigned `transfer`,
 *    simulates it against soroban-testnet, and throws before any signature is
 *    requested (`dist/cjs/exact/client/index.js:291` / `:327`). The script hands
 *    it a signer that throws if called, so reaching the error proves no signing
 *    happened. No seed is needed for these two and none is read.
 *  - `no-payment-response` is **arranged, not observed**. A real facilitator
 *    always echoes `PAYMENT-RESPONSE` when it settles (`@x402/core` 2.34.0
 *    `dist/cjs/http/index.js:1270`), so this state cannot be captured from a
 *    well-behaved one. The script starts a local stub resource server that
 *    answers 402 and withholds the header, and records that fact in the fixture
 *    (`source: "stub-resource-server"`) rather than passing it off as a capture.
 *
 * Run: `pnpm -C examples/broken capture`
 */

import { createServer } from "node:http";

import { ExactStellarScheme } from "@x402/stellar";

import { refuseToSign } from "./guard.js";
import { MISSING_SEED_MESSAGE, readDemoSigner } from "./seed.js";
import { writeFixture, type ScenarioFixture } from "./fixtures.js";

/** USDC on testnet, the asset every scenario pays with (x402-lens fixtures). */
const ASSET = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";

/** The account that holds no trustline for the asset above. */
const NO_TRUSTLINE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";

/** An account that holds the trustline with 100000 stroops. */
const LOW_BALANCE = "GA222IF5CAODCVDK7IAACYHQDDERQFZXF66QYIXJ7S347HC3EPWEWLWO";

/** The payee every scenario pays. */
const PAYEE = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

/** The requirements shape the x402 layer publishes. */
function requirements(amount: string) {
  return {
    scheme: "exact" as const,
    network: "stellar:testnet" as const,
    amount,
    asset: ASSET,
    payTo: PAYEE,
    maxTimeoutSeconds: 60,
    extra: { areFeesSponsored: true },
  };
}

/** The head of the testnet, for the fixture's provenance line. */
async function latestLedger(): Promise<number | null> {
  try {
    const response = await fetch("https://soroban-testnet.stellar.org", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLatestLedger" }),
    });
    const body = (await response.json()) as { result?: { sequence?: number } };
    return typeof body.result?.sequence === "number" ? body.result.sequence : null;
  } catch {
    return null;
  }
}

/**
 * Captures one pre-signing failure against the real testnet.
 *
 * @param scenario - The fixture name to write.
 * @param payer - The account whose simulation is expected to fail.
 * @param amount - The amount in stroops to ask for.
 * @returns The fixture that was written.
 */
async function capturePreSigningFailure(
  scenario: string,
  payer: string,
  amount: string,
  summary: string,
): Promise<ScenarioFixture> {
  const client = new ExactStellarScheme(refuseToSign(payer));
  let fixture: ScenarioFixture | null = null;
  try {
    await client.createPaymentPayload(2, requirements(amount));
    throw new Error(`${scenario}: the client did not throw, so this scenario is not reproducible`);
  } catch (error) {
    if (error instanceof Error && error.message.includes("did not throw")) {
      throw error;
    }
    const named = error as Error & { account?: string; asset?: string; cause?: string };
    fixture = {
      scenario,
      summary,
      source: "testnet",
      capturedAt: new Date().toISOString(),
      ledger: await latestLedger(),
      clientException: {
        kind: "client_exception",
        name: named.name ?? "Error",
        message: named.message ?? String(error),
        account: typeof named.account === "string" ? named.account : null,
        asset: typeof named.asset === "string" ? named.asset : null,
        cause: typeof named.cause === "string" ? named.cause : null,
      },
      facilitator: null,
      paymentResponseHeaderPresent: false,
      paymentResponseHeaderName: null,
      requirements: {
        amount,
        asset: ASSET,
        assetCode: "USDC",
        payTo: PAYEE,
        network: "stellar:testnet",
        payer,
      },
      realTestnet: true,
    };
  }
  writeFixture(scenario, fixture);
  return fixture;
}

/**
 * Captures the missing-receipt scenario from a local stub resource server.
 *
 * The stub is a real HTTP server answering a real request; what makes the
 * scenario *arranged* is that a well-behaved x402 resource server would have
 * echoed `PAYMENT-RESPONSE`, and this one does not. The fixture says so.
 */
async function captureMissingReceipt(): Promise<ScenarioFixture> {
  const server = createServer((request, response) => {
    // Read the body, then answer 402 with no receipt header at all: the state a
    // server is in when it settled but never echoed the outcome back.
    request.resume();
    response.writeHead(402, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: "payment required" }));
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve();
    });
  });
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  try {
    const response = await fetch(`http://127.0.0.1:${String(port)}/resource`, {
      method: "GET",
      headers: { "X-PAYMENT": "stub" },
    });
    const headerNames = [...response.headers.keys()];
    const fixture: ScenarioFixture = {
      scenario: "no-payment-response",
      summary:
        "A 402 response from a resource server that carries neither PAYMENT-RESPONSE nor X-PAYMENT-RESPONSE, so the settlement outcome is not observable by the caller.",
      source: "stub-resource-server",
      capturedAt: new Date().toISOString(),
      ledger: null,
      clientException: null,
      facilitator: null,
      paymentResponseHeaderPresent: headerNames.some(
        (name) =>
          name.toLowerCase() === "payment-response" || name.toLowerCase() === "x-payment-response",
      ),
      paymentResponseHeaderName: null,
      requirements: {
        amount: "100000",
        asset: ASSET,
        assetCode: "USDC",
        payTo: PAYEE,
        network: "stellar:testnet",
        payer: null,
      },
      realTestnet: false,
    };
    writeFixture("no-payment-response", fixture);
    return fixture;
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  }
}

/** Captures every scenario, printing what was written and from where. */
async function main(): Promise<void> {
  const signer = readDemoSigner();
  const one = await capturePreSigningFailure(
    "missing-trustline",
    NO_TRUSTLINE,
    "100000",
    `${NO_TRUSTLINE} holds no trustline for ${ASSET}, so the client's own simulation throws TrustlineMissingError before anything is signed.`,
  );
  const two = await capturePreSigningFailure(
    "insufficient-balance",
    LOW_BALANCE,
    "500000",
    `${LOW_BALANCE} holds a trustline for ${ASSET} with 100000 stroops and the payment asks for 500000, so the client's own simulation throws InsufficientBalanceError before anything is signed.`,
  );
  const three = await captureMissingReceipt();

  const rows = [one, two, three].map((fixture) => ({
    scenario: fixture.scenario,
    source: fixture.source,
    realTestnet: fixture.realTestnet,
    ledger: fixture.ledger,
    exception: fixture.clientException?.name ?? null,
  }));
  process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`);
  if (signer === null) {
    process.stdout.write(`${MISSING_SEED_MESSAGE}\n`);
  }
}

await main();
