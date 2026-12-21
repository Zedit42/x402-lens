/**
 * A Diagnosis factory for the store tests.
 *
 * Only the fields the store cares about vary; everything else is a fixed valid
 * value, so a test that changes one thing is testing that one thing.
 */

import type { Diagnosis } from "@x402-lens/core";

/** Builds one diagnosis, with the traceId and outcome a test asks for. */
export function makeDiagnosis(overrides: Partial<Diagnosis> = {}): Diagnosis {
  const traceId = overrides.traceId ?? "x402:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  return {
    traceId,
    stage: "settle",
    outcome: "failed",
    cause: "no_trustline",
    retryable: false,
    condition: "The payer account holds no trustline for the requested asset.",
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
      account: "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H",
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
      traceCorrelation: "parameters",
      probesRunAt: "2026-12-22T10:00:00.000Z",
    },
    transaction: null,
    explorerUrl: null,
    durationMs: 3,
    settlement: { hash: null, resolved: false, resolvedBy: "absent", ledgerOutcome: null },
    ...overrides,
  };
}
