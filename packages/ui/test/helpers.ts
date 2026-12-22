/**
 * A minimal diagnosis for the shared renderer's tests.
 *
 * Only the fields the renderers read are filled in; the type is the contract,
 * so an added field shows up here as a type error rather than as a silent hole.
 */

import type { Diagnosis } from "@x402-lens/core";

/** A 64-character hex transaction hash for the tests that need one. */
export const SAMPLE_HASH = "7eb6ac0c795412c6497f7b334ec72fecdfc500a55e01313fca94694e01cf095d";

/** Builds one valid diagnosis, with whatever a test wants changed. */
export function makeDiagnosis(overrides: Partial<Diagnosis> = {}): Diagnosis {
  return {
    traceId: "x402:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    stage: "verify",
    outcome: "failed",
    cause: "no_trustline",
    retryable: false,
    condition:
      "The account GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7 holds no trustline for the requested asset.",
    evidence: {
      payerAccountExists: true,
      payerNativeBalance: "10000000",
      trustlineExists: false,
      trustlineLimit: null,
      assetBalance: null,
      requestedAsset: {
        code: "USDC",
        issuer: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
      },
      requestedAmount: "100000",
      network: "stellar:testnet",
      account: "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7",
      accountRole: "payer",
      payeeAccount: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
      payeeTrustlineExists: true,
      paymentResponseHeaderPresent: false,
      paymentResponseHeaderName: null,
      facilitatorStatus: 200,
      facilitatorReason: "invalid_exact_stellar_payload_simulation_failed",
      facilitatorContradictedLedger: false,
      facilitatorExtra: null,
      simulationError: null,
      clientExceptionName: null,
      clientExceptionMessage: null,
      paymentDigest: null,
      traceCorrelation: "payment",
      probesRunAt: "2026-12-22T10:00:00.000Z",
    },
    transaction: null,
    explorerUrl: null,
    durationMs: 3,
    settlement: { hash: null, resolved: false, resolvedBy: "absent", ledgerOutcome: null },
    ...overrides,
  };
}
