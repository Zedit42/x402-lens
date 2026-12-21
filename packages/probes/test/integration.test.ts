/**
 * `diagnose()` fed by real probe runs.
 *
 * The engine never imports this package: the caller runs the probes and hands
 * the result over as `probeResults`. These tests exercise that seam, because it
 * is where a failed read could otherwise turn into a confident wrong answer.
 */

import { describe, expect, it } from "vitest";
import { diagnose } from "@x402-lens/core";
import type { Exchange, ProbeResults } from "@x402-lens/core";

import { fixtureTransport, mockTransport, reply } from "./helpers/mock-rpc.js";
import { fixtureResult } from "./fixtures/index.js";
import { LedgerReader, runProbes } from "../src/index.js";

const ASSET = {
  code: "USDC",
  issuer: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
};
const PAYER = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";
const PAYEE = "GA222IF5CAODCVDK7IAACYHQDDERQFZXF66QYIXJ7S347HC3EPWEWLWO";

/** One exchange whose verify reply is the collapsed simulation failure. */
function exchangeWith(probeResults: ProbeResults): Exchange {
  return {
    traceId: "t-probe",
    stageReached: "verify",
    requirements: {
      amount: "1000000",
      assetCode: ASSET.code,
      asset: ASSET.issuer,
      payTo: PAYEE,
      network: "stellar:testnet",
      payer: PAYER,
    },
    http: {
      paymentRequired: true,
      paymentResponseHeaderPresent: true,
      paymentResponseHeaderName: "PAYMENT-RESPONSE",
      status: 402,
    },
    clientException: null,
    facilitator: {
      kind: "verify_response",
      success: false,
      invalidReason: "invalid_exact_stellar_payload_simulation_failed",
      errorReason: null,
      errorMessage: null,
      transaction: null,
      payer: PAYER,
      network: "stellar:testnet",
      extra: null,
      httpStatus: 200,
    },
    probes: null,
    facilitatorTransportError: null,
    settlementWindow: null,
    capturedAt: "2026-12-21T10:00:00.000Z",
    probeResults,
    resolution: null,
  };
}

describe("diagnose() over a real probe run", () => {
  it("a missing trustline read from the ledger becomes no_trustline", async () => {
    const transport = fixtureTransport({
      simulateTransaction: () => reply(fixtureResult("rpc_trustline_missing")),
    });
    const run = await runProbes(
      new LedgerReader({ url: "https://mock.invalid", fetchImpl: transport.fetch }),
      {
        payer: PAYER,
        payee: null,
        asset: { code: ASSET.code, issuer: ASSET.issuer },
        network: "stellar:testnet",
      },
    );
    const diagnosis = await diagnose(exchangeWith(run.results));
    expect(diagnosis.cause).toBe("no_trustline");
    expect(diagnosis.outcome).toBe("failed");
    expect(diagnosis.retryable).toBe(false);
    expect(diagnosis.evidence.trustlineExists).toBe(false);
  });

  it("an indeterminate probe leaves the cause unknown, never a guess", async () => {
    const transport = mockTransport({
      getLedgerEntries: () => new Response("boom", { status: 500 }),
    });
    const run = await runProbes(
      new LedgerReader({ url: "https://mock.invalid", fetchImpl: transport.fetch }),
      {
        payer: PAYER,
        payee: null,
        asset: { code: ASSET.code, issuer: ASSET.issuer },
        network: "stellar:testnet",
      },
    );
    expect(run.results.payer).toBeNull();
    const diagnosis = await diagnose(exchangeWith(run.results));
    expect(diagnosis.cause).toBe("unknown");
    expect(diagnosis.retryable).toBe(false);
    expect(diagnosis.evidence.simulationError).toContain("HTTP 500");
  });

  it("a healthy account with a low balance becomes insufficient_balance", async () => {
    const transport = fixtureTransport();
    const run = await runProbes(
      new LedgerReader({ url: "https://mock.invalid", fetchImpl: transport.fetch }),
      {
        payer: PAYER,
        payee: null,
        asset: { code: ASSET.code, issuer: ASSET.issuer },
        network: "stellar:testnet",
      },
    );
    const diagnosis = await diagnose(exchangeWith(run.results));
    expect(diagnosis.cause).toBe("insufficient_balance");
    expect(diagnosis.evidence.assetBalance).toBe("100000");
  });
});
