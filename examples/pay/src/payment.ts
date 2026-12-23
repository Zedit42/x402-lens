/**
 * One real x402 `exact` payment on Stellar testnet.
 *
 * The flow, in order, and the only place each step is allowed to happen:
 *
 *  1. The network gate runs first (`resolveTestnet`). Anything that is not the
 *     testnet passphrase stops the process before a keypair exists.
 *  2. `Keypair.random()` creates the payer **in memory**. The seed lives in this
 *     process and nowhere else: it is never written to a file, never printed,
 *     never put in the trace store, never returned. Only the public key is
 *     printed.
 *  3. Friendbot funds it on testnet.
 *  4. A resource server on 127.0.0.1 answers 402 with an `exact` /
 *     `stellar:testnet` accepts entry in `PAYMENT-REQUIRED`.
 *  5. `@x402/stellar`'s own client builds the transfer and signs the auth entry.
 *     This repository does not hand-roll a transaction: the official client
 *     does, which is what makes the settlement a real x402 payment rather than
 *     a shaped transaction.
 *  6. The resource server forwards the signed payload to the facilitator's
 *     `/verify` and `/settle`, echoes `PAYMENT-RESPONSE`, and returns 200.
 *
 * Nothing here is imported by `packages/` or `apps/`: the four read-only
 * packages may not reach a signing path (see eslint.config.js and
 * `test/isolation.test.ts`).
 */

import { Asset, Horizon, Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";

import { x402Client } from "@x402/core/client";
import { x402HTTPClient } from "@x402/core/http";
import type { PaymentPayload, PaymentRequired } from "@x402/core/types";
import { ExactStellarScheme, createEd25519Signer } from "@x402/stellar";

import { assertTestnet, PAY_NETWORK, resolveTestnet } from "./guard.js";

/** The testnet Horizon this script funds through and reads back. */
const HORIZON_URL = "https://horizon-testnet.stellar.org";

/** Friendbot, testnet only. */
const FRIENDBOT_URL = "https://friendbot.stellar.org";

/** The facilitator that settles the payment. */
export const DEFAULT_FACILITATOR_URL = "https://x402.org/facilitator";

/**
 * The native XLM contract on testnet: `Asset.native().contractId(TESTNET)`.
 *
 * XLM is tried first because a fresh friendbot account holds it and therefore
 * needs no trustline; USDC would have to be established first.
 */
export const XLM_SAC_TESTNET = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

/** The price of the resource, in stroops as an integer string: 0.1 XLM. */
export const PRICE_STROOPS = "1000000";

/** The payer, generated in memory. The seed never leaves this object. */
export interface EphemeralPayer {
  /** The public key. Safe to print. */
  address: string;
  /** The signer the official client signs the auth entry with. */
  signer: ReturnType<typeof createEd25519Signer>;
}

/** What one completed payment produced. */
export interface PaidResult {
  /** The payer's public key. */
  payer: string;
  /** The payee's public key. */
  payee: string;
  /** Asset contract the transfer moved. */
  asset: string;
  /** Amount in stroops, integer string. */
  amount: string;
  /** The settled transaction hash, from the facilitator's settle reply. */
  hash: string;
  /** The raw `PAYMENT-RESPONSE` header value the resource server echoed. */
  responseHeader: string;
  /** The HTTP status the paid request returned. */
  status: number;
}

/** The passphrase, after the gate has proved it is testnet's. */
export function requiredPassphrase(): string {
  return resolveTestnet();
}

/**
 * Creates a payer in memory and funds it through friendbot.
 *
 * @returns The payer, with the seed contained in the signer.
 */
export async function createFundedPayer(): Promise<EphemeralPayer> {
  const keypair = Keypair.random();
  const seed = keypair.secret();
  const network = requiredPassphrase();
  assertTestnet(PAY_NETWORK, network);
  const response = await fetch(`${FRIENDBOT_URL}?addr=${keypair.publicKey()}`);
  if (!response.ok) {
    throw new Error(`friendbot answered ${String(response.status)}`);
  }
  const signer = createEd25519Signer(seed, PAY_NETWORK);
  return { address: signer.address, signer };
}

/** A payee that exists on the ledger, so a transfer to it cannot fail for that. */
export async function createFundedPayee(): Promise<string> {
  requiredPassphrase();
  const keypair = Keypair.random();
  const response = await fetch(`${FRIENDBOT_URL}?addr=${keypair.publicKey()}`);
  if (!response.ok) {
    throw new Error(`friendbot answered ${String(response.status)} for the payee`);
  }
  return keypair.publicKey();
}

/** The accepts entry the resource server publishes. */
export function acceptsEntry(payTo: string, asset: string = XLM_SAC_TESTNET) {
  return {
    scheme: "exact",
    network: PAY_NETWORK,
    asset,
    amount: PRICE_STROOPS,
    payTo,
    maxTimeoutSeconds: 60,
    extra: { areFeesSponsored: true },
  };
}

/** The 402 body the resource server answers with, as PAYMENT-REQUIRED carries it. */
export function paymentRequired(payTo: string, url: string, asset: string = XLM_SAC_TESTNET) {
  return {
    x402Version: 2,
    error: "payment required",
    resource: { url, description: "x402-lens example resource", mimeType: "text/plain" },
    accepts: [acceptsEntry(payTo, asset)],
  };
}

/** Reads the live XLM balance of an account, so a failure has a number attached. */
export async function nativeBalance(address: string): Promise<string | null> {
  const server = new Horizon.Server(HORIZON_URL);
  const account = await server.loadAccount(address);
  const native = account.balances.find((balance) => balance.asset_type === "native");
  return native === undefined ? null : native.balance;
}

/** The asset a settlement moved, checked against the contract id on the ledger. */
export function nativeContractId(): string {
  requiredPassphrase();
  return Asset.native().contractId(Networks.TESTNET);
}

/**
 * Runs the whole payment: keypair, friendbot, 402, sign, settle, resource.
 *
 * @param options - Injectable URLs and a status sink, all optional.
 * @returns The settled hash and the response header that proves it.
 */
export async function pay(
  options: {
    facilitatorUrl?: string;
    asset?: string;
    log?: (line: string) => void;
  } = {},
): Promise<PaidResult> {
  const log = options.log ?? ((): void => {});
  const facilitatorUrl = (
    options.facilitatorUrl ??
    process.env["X402_FACILITATOR_URL"] ??
    DEFAULT_FACILITATOR_URL
  ).replace(/\/$/, "");
  const asset = options.asset ?? XLM_SAC_TESTNET;

  requiredPassphrase();
  const payer = await createFundedPayer();
  log(`payer (public key): ${payer.address}`);
  const payee = await createFundedPayee();
  log(`payee (public key): ${payee}`);

  // A minimal resource server on loopback. It publishes the 402, forwards the
  // signed payload to the facilitator and echoes back what the facilitator said.
  const { createServer } = await import("node:http");
  let settleBody: Record<string, unknown> = {};
  let serverUrl = "";

  const server = createServer((request, response) => {
    void (async () => {
      const signature = request.headers["payment-signature"];
      if (typeof signature !== "string" || signature === "") {
        const required = paymentRequired(payee, `${serverUrl}/resource`, asset);
        const encoded = Buffer.from(JSON.stringify(required), "utf8").toString("base64");
        response.writeHead(402, {
          "content-type": "application/json",
          "payment-required": encoded,
        });
        response.end(JSON.stringify(required));
        return;
      }
      const paymentPayload = JSON.parse(
        Buffer.from(signature, "base64").toString("utf8"),
      ) as PaymentPayload;
      const requirements = acceptsEntry(payee, asset);
      const body = {
        x402Version: 2,
        paymentPayload,
        paymentRequirements: requirements,
      };

      const verify = await fetch(`${facilitatorUrl}/verify`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const verifyReply = (await verify.json()) as { isValid?: boolean };
      log(`facilitator /verify → ${String(verify.status)} isValid=${String(verifyReply.isValid)}`);

      const settle = await fetch(`${facilitatorUrl}/settle`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      settleBody = (await settle.json()) as Record<string, unknown>;
      log(`facilitator /settle → ${String(settle.status)}`);
      const header = Buffer.from(JSON.stringify(settleBody), "utf8").toString("base64");
      response.writeHead(200, {
        "content-type": "text/plain",
        "payment-response": header,
      });
      response.end("paid");
    })();
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("could not read the loopback port");
  }
  serverUrl = `http://127.0.0.1:${String(address.port)}`;
  log(`resource server on ${serverUrl}`);

  try {
    const first = await fetch(`${serverUrl}/resource`);
    const requiredHeader = first.headers.get("payment-required");
    if (first.status !== 402 || requiredHeader === null) {
      throw new Error(`expected 402 with PAYMENT-REQUIRED, got ${String(first.status)}`);
    }
    const required = JSON.parse(
      Buffer.from(requiredHeader, "base64").toString("utf8"),
    ) as PaymentRequired;

    const scheme = new ExactStellarScheme(payer.signer);
    const client = new x402Client()
      .register(PAY_NETWORK, scheme)
      // The native XLM contract is not one of @x402/core's default assets, so
      // the client refuses it unless it is named. Naming it costs one line and
      // keeps a spend cap on it: at most the price of this one resource, and
      // only on testnet. The USD cap on default assets is switched off because
      // this script pays nothing but that one contract.
      .setSpendControls({
        maxAmountPerPayment: false,
        allowedAssets: [
          {
            network: PAY_NETWORK,
            asset,
            maxAmountPerPayment: PRICE_STROOPS,
          },
        ],
      });
    const httpClient = new x402HTTPClient(client);
    const payload = await httpClient.createPaymentPayload(required);
    const headers = httpClient.encodePaymentSignatureHeader(payload);
    log("signed the payment payload with the official @x402/stellar client");

    const paid = await fetch(`${serverUrl}/resource`, { headers });
    if (paid.status !== 200) {
      throw new Error(`paid request answered ${String(paid.status)}`);
    }
    const responseHeader = paid.headers.get("payment-response");
    if (responseHeader === null) {
      throw new Error("the resource server echoed no PAYMENT-RESPONSE");
    }
    const hash = typeof settleBody["transaction"] === "string" ? settleBody["transaction"] : "";
    if (hash === "") {
      throw new Error(`facilitator settle carried no transaction: ${JSON.stringify(settleBody)}`);
    }
    // The hash is 64 hex; the response header carries the same string.
    return {
      payer: payer.address,
      payee,
      asset,
      amount: PRICE_STROOPS,
      hash,
      responseHeader,
      status: paid.status,
    };
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
}

/** Decodes a PAYMENT-RESPONSE header into the settle reply it carries. */
export function decodeReceipt(header: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(header, "base64").toString("utf8")) as Record<string, unknown>;
}

/** Reads a transaction back from Horizon, so a hash can be shown as settled. */
export async function readTransaction(hash: string): Promise<{
  successful: boolean;
  ledger: number;
  sourceAccount: string;
}> {
  const response = await fetch(`${HORIZON_URL}/transactions/${hash}`);
  if (!response.ok) {
    throw new Error(`Horizon answered ${String(response.status)} for ${hash}`);
  }
  const body = (await response.json()) as {
    successful?: boolean;
    ledger?: number;
    source_account?: string;
  };
  return {
    successful: body.successful === true,
    ledger: body.ledger ?? 0,
    sourceAccount: body.source_account ?? "",
  };
}

/** The envelope's own transaction source, read from the XDR the client produced. */
export function innerSource(envelopeXdr: string): string {
  requiredPassphrase();
  const envelope = TransactionBuilder.fromXDR(envelopeXdr, Networks.TESTNET);
  // A plain transaction carries `source`; a fee bump carries the inner one.
  return "innerTransaction" in envelope ? envelope.innerTransaction.source : envelope.source;
}
