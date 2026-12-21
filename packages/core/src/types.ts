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
 * `settlement_pending` covers the case where a transaction hash exists but the
 * ledger has not settled on a final state yet. It is never safe to collapse it
 * into `failed`: doing so invites a second payment for one debt.
 *
 * The literal is named after the state BUILD_SPEC.md:179 describes ("Success,
 * failure, and `settlement_pending` where `errorReason` is set **and** a
 * transaction hash is present"), which is also the Cause member's name. The
 * type sketch at BUILD_SPEC.md:79 spells the same third state `pending`; the
 * prose name is the one used here so that one state has one name. See
 * docs/SDK_NOTES.md 10.
 */
export const OUTCOMES = ["ok", "failed", "settlement_pending"] as const;

/** The outcome of a payment attempt. */
export type Outcome = (typeof OUTCOMES)[number];

/**
 * How strongly a `traceId` identifies one payment rather than one set of
 * payment parameters.
 *
 * `payment` means the id was derived from the payment's own signed payload, so
 * two payments that share network, payer, payee, asset and amount still get
 * different ids. `parameters` means no payload was available and the id was
 * derived from the five parameter fields alone; two distinct payments with
 * identical parameters are then indistinguishable (docs/SDK_NOTES.md 25).
 *
 * The mode is reported rather than inferred so a caller can see which of the
 * two it is looking at: falling back silently would make a collision look like
 * a retry.
 */
export const TRACE_CORRELATIONS = ["payment", "parameters"] as const;

/** How strongly the traceId identifies one payment. */
export type TraceCorrelation = (typeof TRACE_CORRELATIONS)[number];

/**
 * Every reason a payment can fail, as a closed set.
 *
 * The fifteen members are BUILD_SPEC.md 5's list, verbatim and in the spec's
 * order, and nothing else: the contract this package publishes is the spec's
 * closed set, so a consumer never sees a cause the spec does not name.
 *
 * Two situations the spec does not name are represented structurally instead
 * (docs/SDK_NOTES.md 7):
 *
 *  - a payment that succeeded has `outcome: "ok"` and `cause: null`;
 *  - a payment the ledger recorded as successful while the facilitator reported
 *    failure has `outcome: "ok"`, `cause: null` and
 *    `evidence.facilitatorContradictedLedger: true`.
 *
 * That second one is a reconciliation result, not a reason to fail, so it does
 * not belong in a set of failure reasons.
 *
 * `unknown` is the escape hatch for facilitator codes this tool does not
 * recognise. An unrecognised code never guesses a more specific cause; the raw
 * string stays in Evidence.facilitatorReason for comparison.
 */
const CAUSE_LIST = [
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

/** The closed cause set: BUILD_SPEC.md 5's fifteen, verbatim and in order. */
export const CAUSES = CAUSE_LIST;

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
  /**
   * The payee account the 402 named, when a payee probe returned a snapshot.
   *
   * `account`/`accountRole` name the one account the cause points at. When both
   * sides of a transfer are missing a trustline the cause points at the payer —
   * the transfer is blocked at the sender, so sending the agent to the payee
   * would be the wrong address — and this pair keeps the payee's own finding
   * visible in the same evidence object rather than dropping it.
   */
  payeeAccount: string | null;
  /** Whether the payee holds a trustline for the requested asset, when probed. */
  payeeTrustlineExists: boolean | null;
  /** Whether a payment response header arrived at all, in either v1 or v2 naming. */
  paymentResponseHeaderPresent: boolean;
  /** Which header name arrived, so a v1/v2 mix-up is visible in the trace. */
  paymentResponseHeaderName: string | null;
  /** HTTP status the facilitator answered with, when it was reached. */
  facilitatorStatus: number | null;
  /** The facilitator's own reason string, verbatim. For comparison only. */
  facilitatorReason: string | null;
  /**
   * True when the ledger recorded the payment as successful while the
   * facilitator reported failure.
   *
   * A reconciliation result rather than a failure reason, which is why it is a
   * field here and not a member of the closed Cause set. When it is true the
   * diagnosis carries `outcome: "ok"` and `cause: null`: the payment happened
   * and nothing further is owed.
   */
  facilitatorContradictedLedger: boolean;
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
  /**
   * `error.name` of a client exception, verbatim, or null when none was thrown.
   *
   * Kept so an unrecognised throw is visible in the trace exactly as it arrived:
   * an untyped `Error` carries no class name of its own, and the message is the
   * only thing that distinguishes one refusal from another.
   */
  clientExceptionName: string | null;
  /** `error.message` of a client exception, verbatim, or null. */
  clientExceptionMessage: string | null;
  /**
   * SHA-256 of the signed payload this attempt carried, hex, or null.
   *
   * The payload itself is never kept: only this digest, which is what the
   * `traceId` is derived from so that two payments with identical parameters
   * cannot collide (docs/SDK_NOTES.md 21). It is also the fixed-length hash
   * BUILD_SPEC.md:192 asks for in place of signature bytes.
   */
  paymentDigest: string | null;
  /** Whether the traceId came from the payload or from the parameters alone. */
  traceCorrelation: TraceCorrelation;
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
  /**
   * Why it failed, from the closed set. `unknown` when we cannot tell.
   *
   * Null when `outcome` is `ok`: there is no failure reason for a payment that
   * went through. The closed set stays exactly the spec's fifteen members, so
   * no synthetic member is invented to fill this field on the happy path.
   */
  cause: Cause | null;
  /**
   * Whether issuing a NEW payment attempt — a new payload, a new signature —
   * carries no double-payment risk and could plausibly succeed.
   *
   * Two things must hold for this to be true:
   *
   *  1. **The previous attempt cannot still move money.** A broadcast hash the
   *     ledger has not resolved makes this false, whatever the facilitator
   *     said, because a second payment would then sit next to one that may
   *     already have settled.
   *  2. **What failed can differ on the next attempt.** A transient condition
   *     (an unresolved settlement, an unreachable facilitator, an authorization
   *     entry whose ledger bound has passed and will be re-signed) qualifies.
   *     A fact about the accounts that a retry cannot change — no trustline,
   *     an empty balance, a wrong asset, a wrong network — does not.
   *
   * `retryable` answers the new-attempt question only. Resubmitting the SAME
   * signed payload is a different operation with different risks, and it is not
   * what this boolean describes.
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
 * A client-side exception, as thrown by the official client.
 *
 * The client calls `handleSimulationResult` twice: once after
 * `AssembledTransaction.build` and once after the auth entry has been signed
 * (`@x402/stellar` 2.34.0, exact/client/index.js lines 305 and 320). So a
 * `TrustlineMissingError` or `InsufficientBalanceError` can be thrown with a
 * signed authorization entry already produced. Neither throw reaches the
 * facilitator, so nothing was broadcast — but "client exception" must never be
 * read as "nothing was signed". This tool makes no such claim anywhere.
 *
 * We accept the exception object itself (structurally) so a caller can hand it
 * over unchanged.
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
  /** Asset code when the 402 published one, e.g. `USDC`. Absent otherwise. */
  assetCode?: string | null;
  /** SEP-41 contract address. */
  asset: string;
  /** Recipient account. */
  payTo: string;
  /** CAIP-2 network. */
  network: string;
  /** Payer account, when known. */
  payer: string | null;
}

/**
 * The time bounds used to interpret a transaction the ledger does not report.
 *
 * A hash that is absent from the ledger means one of two very different things:
 * the transaction has expired and is gone, or the RPC endpoint cannot see back
 * far enough to know. Only the first lets us call it failed; the second is a
 * pending settlement we are blind to.
 */
export interface SettlementWindowInput {
  /** Earliest ledger the signed authorization could have been used at. */
  firstValidLedger: number | null;
  /** Latest ledger the signed authorization stays valid for, when known. */
  lastValidLedger: number | null;
  /** Ledger sequence at the time of the diagnosis. */
  currentLedger: number | null;
  /** How many ledgers back the RPC endpoint answers for. */
  rpcRetentionLedgers: number | null;
}

/** Outputs of the ledger probes, supplied by the caller when already run. */
export interface ProbeResults {
  /** What the account read returned for the payer. */
  payer: AccountSnapshot | null;
  /** What the account read returned for the payee, when it was read. */
  payee: AccountSnapshot | null;
  /** What the transaction read returned for a broadcast hash. */
  transaction: TransactionSnapshot | null;
  /** The simulation error string, when a simulation probe produced one. */
  simulationError: string | null;
  /** ISO 8601 timestamp of the reads above. */
  probesRunAt: string | null;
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
  /** Why the facilitator call itself failed, when it never answered. */
  facilitatorTransportError: string | null;
  /** What the hash resolution rules need to decide `not_found`. */
  settlementWindow: SettlementWindowInput | null;
  /** ISO 8601 timestamp the exchange was captured at. */
  capturedAt: string;
  /** Probe outputs, when the caller already ran them. */
  probeResults?: ProbeResults | null;
  /** A settlement resolution the caller already computed, when it has one. */
  resolution?: SettlementResolution | null;
  /**
   * SHA-256 of the signed payload, hex, when the caller could compute one.
   *
   * Only the digest travels: the transaction envelope never enters this object.
   * When it is present the `traceId` can distinguish two payments that share
   * parameters, and `evidence.traceCorrelation` says so.
   */
  paymentDigest?: string | null;
}
