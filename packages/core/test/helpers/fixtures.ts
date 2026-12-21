import type {
  AccountSnapshot,
  ClientExceptionInput,
  Exchange,
  FacilitatorReplyInput,
  ProbeResults,
  RequirementsInput,
  SettlementResolution,
  TransactionSnapshot,
} from "../../src/index.js";

/** Payer account used across fixtures. */
export const PAYER = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
/** Payee account used across fixtures. */
export const PAYEE = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
/** SEP-41 contract address used across fixtures. */
export const ASSET = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
/** A 64-character transaction hash. */
export const HASH = "a".repeat(64);

/** Requirements with an unfunded-looking amount in stroops. */
export function requirements(overrides: Partial<RequirementsInput> = {}): RequirementsInput {
  return {
    amount: "1000000",
    assetCode: "USDC",
    asset: ASSET,
    payTo: PAYEE,
    network: "stellar:testnet",
    payer: PAYER,
    ...overrides,
  };
}

/** A healthy account snapshot. */
export function account(overrides: Partial<AccountSnapshot> = {}): AccountSnapshot {
  return {
    exists: true,
    nativeBalance: "50000000",
    trustlineExists: true,
    trustlineLimit: "9223372036854775807",
    assetBalance: "9000000",
    ...overrides,
  };
}

/** A settle reply builder. */
export function settle(overrides: Partial<FacilitatorReplyInput> = {}): FacilitatorReplyInput {
  return {
    kind: "settle_response",
    success: false,
    invalidReason: null,
    errorReason: null,
    errorMessage: null,
    transaction: null,
    payer: PAYER,
    network: "stellar:testnet",
    extra: null,
    httpStatus: 200,
    ...overrides,
  };
}

/** A verify reply builder. */
export function verify(overrides: Partial<FacilitatorReplyInput> = {}): FacilitatorReplyInput {
  return {
    kind: "verify_response",
    success: null,
    invalidReason: null,
    errorReason: null,
    errorMessage: null,
    transaction: null,
    payer: PAYER,
    network: "stellar:testnet",
    extra: null,
    httpStatus: 200,
    ...overrides,
  };
}

/** A client exception builder. */
export function clientException(
  overrides: Partial<ClientExceptionInput> = {},
): ClientExceptionInput {
  return {
    kind: "client_exception",
    name: "TrustlineMissingError",
    message: "trustline entry is missing for account",
    account: PAYER,
    asset: ASSET,
    cause: "HostError: Error(Contract, #13)",
    ...overrides,
  };
}

/** Probe outputs builder. */
export function probes(overrides: Partial<ProbeResults> = {}): ProbeResults {
  return {
    payer: account(),
    payee: null,
    transaction: null,
    simulationError: null,
    probesRunAt: "2026-12-21T10:00:00.000Z",
    ...overrides,
  };
}

/** A settlement resolution builder. */
export function resolution(overrides: Partial<SettlementResolution> = {}): SettlementResolution {
  return {
    hash: HASH,
    resolved: false,
    resolvedBy: "absent",
    ledgerOutcome: null,
    ...overrides,
  };
}

/** An exchange builder with sane defaults. */
export function exchange(overrides: Partial<Exchange> = {}): Exchange {
  return {
    traceId: "t-1",
    stageReached: "settle",
    requirements: requirements(),
    http: {
      paymentRequired: true,
      paymentResponseHeaderPresent: true,
      paymentResponseHeaderName: "PAYMENT-RESPONSE",
      status: 402,
    },
    clientException: null,
    facilitator: null,
    probes: null,
    facilitatorTransportError: null,
    settlementWindow: null,
    capturedAt: "2026-12-21T10:00:00.000Z",
    probeResults: null,
    resolution: null,
    ...overrides,
  };
}

/** Transaction snapshot builder. */
export function tx(outcome: TransactionSnapshot["outcome"]): TransactionSnapshot {
  return { outcome, ledger: outcome === "not_found" ? null : 12345 };
}
