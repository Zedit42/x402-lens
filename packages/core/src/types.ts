/**
 * The diagnosis contract for x402-lens.
 *
 * This file is the product: every other module exists to produce the objects
 * declared here. It contains no logic and performs no I/O.
 *
 * Codes, field names and error shapes below were reconciled against
 * `@x402/stellar` 2.34.0 and `@x402/core` 2.34.0. See docs/SDK_NOTES.md for the
 * exact source locations behind each claim.
 */

/**
 * The lifecycle stages of an x402 payment, in the order they occur.
 *
 * `confirm` is separate from `settle` on purpose: the facilitator can hand back
 * a transaction hash without the ledger having decided the outcome, and that gap
 * is where this tool earns its keep.
 */
export const STAGES = [
  "challenge", // server returned 402, requirements parsed
  "sign", // client built and signed the Soroban auth entry
  "verify", // facilitator verify step
  "settle", // facilitator settle step
  "confirm", // on-chain confirmation of the settlement tx
  "deliver", // resource returned to the caller
] as const;

/** One of the six lifecycle stages. */
export type Stage = (typeof STAGES)[number];

/**
 * Three outcomes, not two.
 *
 * `pending` covers the case where a transaction hash exists but the ledger has
 * not settled on a final state yet. It is never safe to collapse `pending` into
 * `failed`: doing so invites a second payment for one debt.
 */
export const OUTCOMES = ["ok", "failed", "pending"] as const;

/** The outcome of a payment attempt. */
export type Outcome = (typeof OUTCOMES)[number];

/**
 * Every reason a payment can fail, as a closed set.
 *
 * `unknown` is the escape hatch for facilitator codes this tool does not
 * recognise. An unrecognised code never guesses a more specific cause; the raw
 * string stays in Evidence.facilitatorReason for comparison.
 */
export const CAUSES = [
  "account_not_found",
  "account_unfunded",
  "no_trustline",
  "insufficient_balance",
  "asset_mismatch",
  "network_mismatch",
  "amount_mismatch",
  "auth_entry_expired",
  "auth_entry_mismatch",
  "spend_cap_exceeded",
  "payment_response_missing",
  "facilitator_rejected",
  "facilitator_unreachable",
  "settlement_pending",
  "unknown",
] as const;

/** A single cause from the closed set above. */
export type Cause = (typeof CAUSES)[number];

/**
 * Which account a piece of evidence describes.
 *
 * Stellar is the reason this field exists: a missing trustline can belong to the
 * payer or to the payee, and the official client reports both under one error
 * class whose `account` property is the only thing that tells them apart.
 */
export type AccountRole = "payer" | "payee";

/** Asset identity as the 402 requirements described it. */
export interface RequestedAsset {
  /** Asset code as published in the requirements (`USDC` for the default asset). */
  code: string;
  /** SEP-41 contract address, `C...`, that the payment must move. */
  issuer: string;
}

/**
 * What WE observed, never what the facilitator claimed.
 *
 * `facilitatorReason` is the one exception and it is fenced off deliberately: it
 * is the facilitator's string kept verbatim for comparison, and it is never the
 * basis of a `cause`.
 */
export interface Evidence {
  /** Whether the account the finding concerns exists on the ledger. */
  payerAccountExists: boolean | null;
  /** Native XLM balance in stroops, as an integer string. Never a float. */
  payerNativeBalance: string | null;
  /** Whether a trustline for the requested asset exists on `account`. */
  trustlineExists: boolean | null;
  /** Trustline limit in stroops, integer string. */
  trustlineLimit: string | null;
  /** Asset balance in stroops, integer string. */
  assetBalance: string | null;
  /** The asset the 402 requirements asked for. */
  requestedAsset: RequestedAsset | null;
  /** The amount the 402 requirements asked for, in stroops, integer string. */
  requestedAmount: string | null;
  /** CAIP-2 network identifier, e.g. `stellar:testnet`. */
  network: string | null;
  /** Which account the trustline and balance observations belong to. */
  account: string | null;
  /** Whether `account` is the payer or the payee of the attempted transfer. */
  accountRole: AccountRole | null;
  /** Whether a payment response header arrived at all, in either v1 or v2 naming. */
  paymentResponseHeaderPresent: boolean;
  /** Which header name arrived, so a v1/v2 mix-up is visible in the trace. */
  paymentResponseHeaderName: string | null;
  /** HTTP status the facilitator answered with, when it was reached. */
  facilitatorStatus: number | null;
  /** The facilitator's own reason string, verbatim. For comparison only. */
  facilitatorReason: string | null;
  /**
   * Extra fields the facilitator attached, such as `retryable` and `rpcStatus`.
   *
   * The Stellar facilitator sets `extra.retryable` when Soroban RPC answers
   * TRY_AGAIN_LATER, and that flag is authoritative for that shape.
   */
  facilitatorExtra: Record<string, unknown> | null;
  /**
   * The simulation error string, when we ran our own simulation probe.
   *
   * The official facilitator logs this to stderr and discards it, which is why
   * a missing trustline and an empty balance look identical in its response.
   */
  simulationError: string | null;
  /** ISO 8601 timestamp of the ledger reads that filled this evidence. */
  probesRunAt: string;
}

/**
 * How the transaction hash, when present, was reconciled.
 *
 * A hash from the facilitator is a claim, not a result. `resolvedBy` records who
 * settled it: the ledger (trustworthy), the facilitator (only when it reported
 * success), or nobody (`absent`).
 */
export interface SettlementResolution {
  /** Transaction hash when one was broadcast, else null. */
  hash: string | null;
  /** True once a final state is known, from the ledger or from a success reply. */
  resolved: boolean;
  /** Who supplied the final state. `absent` means no hash was broadcast. */
  resolvedBy: "ledger" | "facilitator" | "absent";
  /** What we saw on the ledger for this hash, when we looked. */
  ledgerOutcome: "success" | "failed" | "not_found" | "unknown" | null;
}

/** The product. Everything else in this repository exists to produce this object. */
export interface Diagnosis {
  /** Groups every settlement attempt belonging to one logical payment. */
  traceId: string;
  /** The stage the payment reached. */
  stage: Stage;
  /** Outcome at the time of diagnosis. */
  outcome: Outcome;
  /** Why it failed, from the closed set. `unknown` when we cannot tell. */
  cause: Cause;
  /**
   * Whether submitting a new payment attempt with the same payload is safe.
   *
   * True only when the previous attempt cannot have moved money, or when the
   * ledger has confirmed the previous attempt failed. False while a broadcast
   * hash is unresolved, because a retry there risks paying twice.
   */
  retryable: boolean;
  /**
   * Plain English statement of what must be true for this payment to succeed.
   *
   * A condition, not an instruction. No commands, no code, no addresses to run
   * anything against. See condition.ts for the shape check that enforces this.
   */
  condition: string;
  /** What we observed directly. */
  evidence: Evidence;
  /** Stellar transaction hash when one was broadcast, else null. */
  transaction: string | null;
  /** stellar.expert link when `transaction` is set, else null. */
  explorerUrl: string | null;
  /** Wall-clock time the diagnosis took, in milliseconds. */
  durationMs: number;
  /** How the transaction hash was reconciled. */
  settlement: SettlementResolution;
}

/**
 * A ledger read, injected rather than imported.
 *
 * `diagnose()` takes these as a dependency so the engine stays offline in tests
 * and the network lives in exactly one place.
 */
export interface LedgerProbes {
  /** Reads an account's existence, native balance and trustline for one asset. */
  readAccount(input: {
    account: string;
    asset: RequestedAsset;
    network: string;
  }): Promise<AccountSnapshot>;
  /** Reads the ledger's view of a transaction hash. */
  readTransaction(input: { hash: string; network: string }): Promise<TransactionSnapshot>;
}

/** What a single account read returns. All amounts are integer stroop strings. */
export interface AccountSnapshot {
  exists: boolean;
  nativeBalance: string | null;
  trustlineExists: boolean | null;
  trustlineLimit: string | null;
  assetBalance: string | null;
}

/** What a transaction read returns. */
export interface TransactionSnapshot {
  outcome: "success" | "failed" | "not_found" | "unknown";
  /** Ledger sequence the transaction closed in, when known. */
  ledger: number | null;
}

/**
 * A client-side exception as thrown before signing.
 *
 * The official client throws `TrustlineMissingError` or `InsufficientBalanceError`
 * during simulation, before any request reaches the facilitator. We accept the
 * exception object itself (structurally) so a caller can hand it over unchanged.
 */
export interface ClientExceptionInput {
  /** Discriminator. */
  kind: "client_exception";
  /** `error.name`, e.g. `TrustlineMissingError`. */
  name: string;
  /** `error.message`. */
  message: string;
  /** `error.account`, the account the error is about, when the class carries one. */
  account: string | null;
  /** `error.asset`, the SEP-41 contract address, when present. */
  asset: string | null;
  /** `error.cause`, the raw simulation error string, when present. */
  cause: string | null;
}

/**
 * A verify or settle reply from a facilitator, captured as it arrived.
 *
 * Field names follow `@x402/core` 2.34.0: `VerifyResponse` uses `invalidReason`,
 * `SettleResponse` uses `errorReason`.
 */
export interface FacilitatorReplyInput {
  /** Discriminator. */
  kind: "verify_response" | "settle_response";
  /** True when the facilitator accepted. Absent on a verify reply that omits it. */
  success: boolean | null;
  /** `invalidReason` for verify replies. */
  invalidReason: string | null;
  /** `errorReason` for settle replies. */
  errorReason: string | null;
  /** `invalidMessage` or `errorMessage`, whichever the reply carried. */
  errorMessage: string | null;
  /** Transaction hash, empty string when nothing was broadcast. */
  transaction: string | null;
  /** Payer the facilitator attributed the payment to. */
  payer: string | null;
  /** Network the reply names. */
  network: string | null;
  /** The reply's `extra` object, carried through untouched. */
  extra: Record<string, unknown> | null;
  /** HTTP status of the facilitator call, when it was reached. */
  httpStatus: number | null;
}

/** Facts about the HTTP exchange between client and resource server. */
export interface HttpExchangeInput {
  /** Whether the resource server answered 402. */
  paymentRequired: boolean;
  /** The payment response header name that arrived, if any. */
  paymentResponseHeaderName: string | null;
  /** Whether the header arrived at all. */
  paymentResponseHeaderPresent: boolean;
  /** Resource server status code, when a response was received. */
  status: number | null;
}

/** The payment requirements the 402 published. */
export interface RequirementsInput {
  /** Amount in stroops, integer string. */
  amount: string;
  /** SEP-41 contract address. */
  asset: string;
  /** Recipient account. */
  payTo: string;
  /** CAIP-2 network. */
  network: string;
  /** Payer account, when known. */
  payer: string | null;
}

/** Everything diagnose() is allowed to see about one attempt. */
export interface Exchange {
  /** Groups attempts belonging to one logical payment. */
  traceId: string;
  /** The furthest stage the attempt reached. */
  stageReached: Stage;
  /** What the 402 asked for. */
  requirements: RequirementsInput | null;
  /** What the HTTP layer saw. */
  http: HttpExchangeInput | null;
  /** The client exception, when the client threw before contacting anyone. */
  clientException: ClientExceptionInput | null;
  /** The facilitator reply, when one arrived. */
  facilitator: FacilitatorReplyInput | null;
  /** Ledger probes. Absent for the happy path, which must never call them. */
  probes: LedgerProbes | null;
  /** ISO 8601 timestamp the exchange was captured at. */
  capturedAt: string;
}
