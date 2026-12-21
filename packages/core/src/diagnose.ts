/**
 * The diagnosis engine.
 *
 * One function, one input, one output. It performs no I/O except through the
 * probes the caller injects, and it never assigns `retryable` itself: every
 * result goes through resolveRetryable() so the double-payment invariants hold
 * for all inputs rather than for the inputs someone remembered to think about.
 *
 * Precedence, highest first, each rule overriding any rule below it:
 *
 *  1. uncertainty gate — a non-empty hash the ledger has not resolved
 *  2. resolved settlement — ledger or facilitator said the payment finished
 *  3. submission-retryable — the facilitator's own transient refusal, no hash
 *  4. client exception — the official client threw before any facilitator call
 *  5. simulation failure — disambiguated by probes, or unknown without them
 *  6. recognised code — mapped through CODE_TO_CAUSE, else unknown
 *
 * The cause of rule 3 comes from CODE_TO_CAUSE like every other code; the rule
 * only decides `retryable`, from the facilitator's own extra.retryable flag.
 */

import { isSpendControlsRejection } from "./client-errors.js";
import { isConditionShaped } from "./condition.js";
import { resolveRetryable } from "./retryable.js";
import { effectiveSettlement, hashOf } from "./settlement.js";
import { compareStroops } from "./stroops.js";
import {
  CAUSE_TABLE,
  CODE_TO_CAUSE,
  LEDGER_SUCCESS_OVERRIDE_CONDITION,
  SETTLED_CONDITION,
  SUBMISSION_RETRYABLE_CODE,
  renderCondition,
  type ConditionValues,
} from "./taxonomy.js";
import type {
  AccountRole,
  AccountSnapshot,
  Cause,
  ClientExceptionInput,
  Diagnosis,
  Evidence,
  Exchange,
  FacilitatorReplyInput,
  Outcome,
  ProbeResults,
  SettlementResolution,
  Stage,
  TransactionSnapshot,
} from "./types.js";

/** Mutable accumulator used inside diagnose(); never leaves this module. */
interface Draft {
  stage: Stage;
  outcome: Outcome;
  /** Null when the payment succeeded: there is no failure reason to name. */
  cause: Cause | null;
  suggestedRetryable: boolean;
  values: ConditionValues;
  overrideCondition: string | null;
}

/** Builds the evidence object from what the exchange actually carries. */
function buildEvidence(
  exchange: Exchange,
  probes: ProbeResults | null,
  reply: FacilitatorReplyInput | null,
): Evidence {
  const payer = probes?.payer ?? null;
  const requirements = exchange.requirements ?? null;
  return {
    payerAccountExists: payer === null ? null : payer.exists,
    payerNativeBalance: payer === null ? null : payer.nativeBalance,
    trustlineExists: payer === null ? null : payer.trustlineExists,
    trustlineLimit: payer === null ? null : payer.trustlineLimit,
    assetBalance: payer === null ? null : payer.assetBalance,
    requestedAsset:
      requirements === null
        ? null
        : { code: requirements.assetCode ?? "", issuer: requirements.asset },
    requestedAmount: requirements?.amount ?? null,
    network: requirements?.network ?? reply?.network ?? null,
    account: null,
    accountRole: null,
    payeeAccount: requirements?.payTo ?? null,
    payeeTrustlineExists:
      (probes?.payee ?? null) === null ? null : (probes?.payee?.trustlineExists ?? null),
    paymentResponseHeaderPresent: exchange.http?.paymentResponseHeaderPresent ?? false,
    paymentResponseHeaderName: exchange.http?.paymentResponseHeaderName ?? null,
    facilitatorStatus: reply?.httpStatus ?? null,
    facilitatorReason: reply?.invalidReason ?? reply?.errorReason ?? null,
    facilitatorContradictedLedger: false,
    facilitatorExtra: reply?.extra ?? null,
    simulationError: probes?.simulationError ?? null,
    clientExceptionName: null,
    clientExceptionMessage: null,
    paymentDigest: exchange.paymentDigest ?? null,
    traceCorrelation: (exchange.paymentDigest ?? null) === null ? "parameters" : "payment",
    probesRunAt: probes?.probesRunAt ?? new Date().toISOString(),
  };
}

/** Maps a facilitator reply onto the code that describes it. */
function replyCode(reply: FacilitatorReplyInput | null): string | null {
  if (reply === null) {
    return null;
  }
  return reply.invalidReason ?? reply.errorReason ?? null;
}

/**
 * Turns an official-client exception into a cause, account and role.
 *
 * The role cannot be read off the exception class: the client raises
 * TrustlineMissingError for the payee too, and only the account it carries
 * distinguishes them (docs/SDK_NOTES.md §2).
 *
 * Only two names are typed by `@x402/stellar` 2.34.0, and both are matched
 * first. Everything else the client refuses arrives from `@x402/core` as an
 * untyped `Error`, so one message prefix is checked — the spend-controls
 * refusal (docs/SDK_NOTES.md §13). Anything still unrecognised is `unknown`,
 * never `no_trustline`: guessing the most common cause from an unknown throw
 * would assert something about an account that nobody observed.
 */
function fromClientException(exception: ClientExceptionInput): {
  cause: Cause;
  account: string | null;
  role: AccountRole | null;
} {
  const account = exception.account;
  let cause: Cause;
  if (exception.name === "TrustlineMissingError") {
    cause = "no_trustline";
  } else if (exception.name === "InsufficientBalanceError") {
    cause = "insufficient_balance";
  } else if (isSpendControlsRejection(exception.name, exception.message)) {
    cause = "spend_cap_exceeded";
  } else {
    cause = "unknown";
  }
  return { cause, account, role: null };
}

/** Decides the role of an account named by a throw, given the 402's payee. */
function roleFor(account: string | null, payee: string | null | undefined): AccountRole | null {
  if (account === null) {
    return null;
  }
  if (typeof payee === "string" && account === payee) {
    return "payee";
  }
  return "payer";
}

/** Chooses the probe-derived cause for a simulation failure, when probes ran. */
function causeFromProbes(payer: AccountSnapshot | null, amount: string | null): Cause | null {
  if (payer === null) {
    return null;
  }
  if (!payer.exists) {
    return "account_not_found";
  }
  if (payer.nativeBalance !== null && compareStroops(payer.nativeBalance, "0") === 0) {
    return "account_unfunded";
  }
  if (payer.trustlineExists === false) {
    return "no_trustline";
  }
  if (
    payer.assetBalance !== null &&
    amount !== null &&
    compareStroops(payer.assetBalance, amount) === -1
  ) {
    return "insufficient_balance";
  }
  return null;
}

/** stellar.expert URL for a hash on a known network, else null. */
function explorerUrlFor(hash: string | null, network: string | null): string | null {
  if (hash === null || network === null) {
    return null;
  }
  const net = network.endsWith("pubnet") || network.includes("public") ? "public" : "testnet";
  return `https://stellar.expert/explorer/${net}/tx/${hash}`;
}

/** The number of milliseconds an operation took, computed as a difference. */
function elapsedMs(startedAt: number): number {
  return Math.max(0, Date.now() - startedAt);
}

/**
 * Diagnoses one payment attempt.
 *
 * @param exchange - Everything observed about the attempt, including probe
 * outputs when the caller already ran them.
 * @returns A Diagnosis whose `retryable` has passed through resolveRetryable(),
 * whose `condition` has passed isConditionShaped(), and whose `cause` is a
 * member of the closed set.
 *
 * Probes are called only when they are needed and only when the caller supplied
 * a `probes` implementation: a successful reply with no hash never touches them,
 * which is the happy-path rule from BUILD_SPEC.md §9. The function never throws
 * for a malformed or unfamiliar reply: an unreadable input produces
 * `cause: "unknown"` with the raw string kept in evidence.
 */
export async function diagnose(exchange: Exchange): Promise<Diagnosis> {
  const startedAt = Date.now();
  const reply = exchange.facilitator;
  const requirements = exchange.requirements;
  let probes: ProbeResults | null = exchange.probeResults ?? null;
  let settlement: SettlementResolution = effectiveSettlement(reply, exchange.resolution ?? null);
  const hash = settlement.hash ?? hashOf(reply);
  if (settlement.hash !== hash) {
    settlement = { ...settlement, hash };
  }

  // Read the ledger only for a hash that arrived unresolved and a probe pair to
  // read it with. This is the one place the engine can resolve a hash itself.
  if (
    hash !== null &&
    settlement.resolved !== true &&
    exchange.probes !== null &&
    (probes?.transaction ?? null) === null
  ) {
    let snapshot: TransactionSnapshot | null = null;
    try {
      snapshot = await exchange.probes.readTransaction({
        hash,
        network: requirements?.network ?? reply?.network ?? "",
      });
    } catch (error) {
      // A failed transaction read leaves the hash unresolved, which is the
      // conservative direction: rule 1 keeps the outcome at settlement_pending
      // and retryable false rather than claiming a settlement it never saw.
      snapshot = null;
      probes = {
        payer: probes?.payer ?? null,
        payee: probes?.payee ?? null,
        transaction: null,
        simulationError: reasonOf(error),
        probesRunAt: new Date().toISOString(),
      };
    }
    settlement = {
      hash,
      resolved:
        snapshot !== null && (snapshot.outcome === "success" || snapshot.outcome === "failed"),
      resolvedBy: "ledger",
      ledgerOutcome: snapshot?.outcome ?? "unknown",
    };
    probes = {
      payer: probes?.payer ?? null,
      payee: probes?.payee ?? null,
      transaction: snapshot,
      simulationError: probes?.simulationError ?? null,
      probesRunAt: probes?.probesRunAt ?? new Date().toISOString(),
    };
  }

  /** A raw failure reason, never interpreted. */
  function reasonOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  // Payer probes are needed only once the attempt is already known not to be a
  // plain success. A success reply with no hash leaves `probes` untouched.
  const isPlainSuccess =
    reply?.success === true && hash === null && exchange.clientException === null;
  if (
    !isPlainSuccess &&
    probes === null &&
    exchange.probes !== null &&
    exchange.stageReached !== "challenge"
  ) {
    const payerAccount = requirements?.payer ?? reply?.payer ?? null;
    const payeeAccount = requirements?.payTo ?? null;
    const reads: Array<Promise<AccountSnapshot>> = [];
    if (payerAccount !== null && requirements !== null) {
      reads.push(
        exchange.probes.readAccount({
          account: payerAccount,
          asset: { code: requirements.assetCode ?? "", issuer: requirements.asset },
          network: requirements.network,
        }),
      );
    }
    if (payeeAccount !== null && requirements !== null && payeeAccount !== payerAccount) {
      reads.push(
        exchange.probes.readAccount({
          account: payeeAccount,
          asset: { code: requirements.assetCode ?? "", issuer: requirements.asset },
          network: requirements.network,
        }),
      );
    }
    // allSettled, not all: a probe that throws a timeout or an HTTP error must
    // not blow up diagnose() and must not take the other account's read with
    // it. A rejected read becomes a null snapshot, which no rule derives a
    // cause from, so a failed probe can never be reported as a missing
    // trustline. The raw reason is carried in the evidence instead.
    const settled = await Promise.allSettled(reads);
    const snapshots = settled.map((outcome) =>
      outcome.status === "fulfilled" ? outcome.value : null,
    );
    const failures = settled
      .filter((outcome): outcome is PromiseRejectedResult => outcome.status === "rejected")
      .map((outcome) => reasonOf(outcome.reason));
    probes = {
      payer: snapshots[0] ?? null,
      payee: snapshots[1] ?? null,
      transaction: null,
      simulationError: failures.length > 0 ? failures.join("; ") : null,
      probesRunAt: new Date().toISOString(),
    };
  }

  const evidence = buildEvidence(exchange, probes, reply);
  const values: ConditionValues = {
    account: requirements?.payer ?? reply?.payer ?? null,
    asset: requirements?.asset ?? null,
    amount: requirements?.amount ?? null,
    network: requirements?.network ?? reply?.network ?? null,
    hash,
  };
  const code = replyCode(reply);
  const hashPresent = hash !== null;

  let draft: Draft | null = null;

  // ---- rule 1: the uncertainty gate -------------------------------------
  // A hash that the ledger has not resolved outranks every other rule: the
  // facilitator's code is a claim, and a second payment while this one may
  // still settle is the one unrecoverable mistake this tool exists to prevent.
  if (hashPresent && settlement.resolved !== true) {
    draft = {
      stage: "confirm",
      outcome: "settlement_pending",
      cause: "settlement_pending",
      suggestedRetryable: CAUSE_TABLE.settlement_pending.retryable,
      values,
      overrideCondition: null,
    };
  }

  // ---- rule 2: a resolved settlement ------------------------------------
  if (draft === null && settlement.resolved === true) {
    const ledgerOutcome = settlement.ledgerOutcome;
    if (ledgerOutcome === "success") {
      const reportedFailure = reply !== null && reply.success === false;
      evidence.facilitatorContradictedLedger = reportedFailure;
      draft = {
        stage: "confirm",
        outcome: "ok",
        cause: null,
        suggestedRetryable: false,
        values,
        overrideCondition: reportedFailure
          ? renderCondition(LEDGER_SUCCESS_OVERRIDE_CONDITION, values)
          : renderCondition(SETTLED_CONDITION, values),
      };
    } else if (ledgerOutcome === "failed") {
      const mapped = code === null ? null : (CODE_TO_CAUSE[code] ?? null);
      const usable =
        mapped !== null && mapped !== "settlement_pending" && mapped !== "unknown" ? mapped : null;
      draft = {
        stage: "confirm",
        outcome: "failed",
        cause: usable ?? "unknown",
        suggestedRetryable: usable === null ? false : CAUSE_TABLE[usable].retryable,
        values,
        overrideCondition: null,
      };
    } else if (settlement.resolvedBy === "facilitator") {
      // The facilitator itself reported success, which types.ts accepts as a
      // final state for this purpose. Its own report is the only evidence here.
      draft = {
        stage: "confirm",
        outcome: "ok",
        cause: null,
        suggestedRetryable: false,
        values,
        overrideCondition: renderCondition(SETTLED_CONDITION, values),
      };
    } else {
      // The facilitator claims a final state, the ledger does not corroborate
      // it and supplies nothing to say what happened. That is the gate again.
      draft = {
        stage: "confirm",
        outcome: "settlement_pending",
        cause: "settlement_pending",
        suggestedRetryable: CAUSE_TABLE.settlement_pending.retryable,
        values,
        overrideCondition: null,
      };
    }
  }

  // ---- rule 3: the facilitator's own transient refusal -------------------
  if (draft === null && code === SUBMISSION_RETRYABLE_CODE && !hashPresent) {
    // The cause is the table's, the same as for any other recognised code.
    // What this rule adds is that the facilitator states retryability itself in
    // extra.retryable, and that flag is authoritative for this one shape: it
    // can keep a true suggestion true or pull it down to false, never raise it.
    const extraRetryable = reply?.extra?.["retryable"] === true;
    const cause: Cause = CODE_TO_CAUSE[SUBMISSION_RETRYABLE_CODE] ?? "unknown";
    draft = {
      stage: "settle",
      outcome: "failed",
      cause,
      suggestedRetryable: extraRetryable && CAUSE_TABLE[cause].retryable,
      values,
      overrideCondition: null,
    };
  }

  // ---- rule 4: the client threw before any facilitator call --------------
  if (draft === null && exchange.clientException !== null) {
    const thrown = fromClientException(exchange.clientException);
    draft = {
      stage: "sign",
      outcome: "failed",
      cause: thrown.cause,
      suggestedRetryable: CAUSE_TABLE[thrown.cause].retryable,
      values: { ...values, account: thrown.account ?? values.account ?? null },
      overrideCondition: null,
    };
    evidence.account = thrown.account;
    evidence.accountRole = roleFor(thrown.account, requirements?.payTo ?? null);
    evidence.simulationError = exchange.clientException.cause ?? evidence.simulationError;
    evidence.clientExceptionName = exchange.clientException.name;
    evidence.clientExceptionMessage = exchange.clientException.message;
  }

  // ---- rule 5: simulation failure, disambiguated by probes only ----------
  if (draft === null && code === "invalid_exact_stellar_payload_simulation_failed") {
    const payerSnapshot = probes?.payer ?? null;
    const payeeSnapshot = probes?.payee ?? null;
    const payeeMissingTrustline = payeeSnapshot !== null && payeeSnapshot.trustlineExists === false;
    const payerCause = causeFromProbes(payerSnapshot, requirements?.amount ?? null);
    // Payer-side findings win. When the payer is already the reason the
    // transfer cannot go through, naming the payee instead would send the agent
    // to the wrong account: nothing the payee does unblocks a payer that has no
    // trustline of its own. The payee's own finding is not lost — it stays in
    // evidence.payeeTrustlineExists and evidence.payeeAccount.
    const derived: Cause | null =
      payerCause !== null ? payerCause : payeeMissingTrustline ? "no_trustline" : null;
    if (derived === null) {
      draft = {
        stage: "verify",
        outcome: "failed",
        cause: "unknown",
        suggestedRetryable: false,
        values,
        overrideCondition:
          "The facilitator reported a failed simulation without saying which check failed, so the account's trustline for the requested asset and its balance in that asset decide which of the two applies.",
      };
    } else {
      draft = {
        stage: "verify",
        outcome: "failed",
        cause: derived,
        suggestedRetryable: CAUSE_TABLE[derived].retryable,
        values,
        overrideCondition: null,
      };
      if (payerCause === null && payeeMissingTrustline) {
        evidence.account = requirements?.payTo ?? null;
        evidence.accountRole = "payee";
        evidence.trustlineExists = false;
      } else if (payerSnapshot !== null) {
        evidence.account = requirements?.payer ?? reply?.payer ?? null;
        evidence.accountRole = "payer";
      }
    }
  }

  // ---- rule 6: a code we recognise, or the unknown fallback ---------------
  if (draft === null && code !== null) {
    const mapped = CODE_TO_CAUSE[code];
    const recognised = mapped !== undefined && mapped !== "unknown";
    const cause: Cause = recognised ? mapped : "unknown";
    draft = {
      stage: exchange.stageReached,
      outcome:
        CAUSE_TABLE[cause].outcome === "settlement_pending" ? "failed" : CAUSE_TABLE[cause].outcome,
      cause,
      suggestedRetryable: CAUSE_TABLE[cause].retryable,
      values,
      overrideCondition: null,
    };
  }

  // ---- the shapes that carry no code at all -------------------------------
  if (draft === null && exchange.facilitatorTransportError !== null) {
    draft = {
      stage: "verify",
      outcome: "failed",
      cause: "facilitator_unreachable",
      suggestedRetryable: CAUSE_TABLE.facilitator_unreachable.retryable,
      values,
      overrideCondition: null,
    };
  }

  if (
    draft === null &&
    exchange.http !== null &&
    exchange.http.paymentRequired &&
    !exchange.http.paymentResponseHeaderPresent
  ) {
    draft = {
      stage: "deliver",
      outcome: "failed",
      cause: "payment_response_missing",
      suggestedRetryable: CAUSE_TABLE.payment_response_missing.retryable,
      values,
      overrideCondition: null,
    };
  }

  if (draft === null && reply?.success === true) {
    draft = {
      stage: exchange.stageReached,
      outcome: "ok",
      cause: null,
      suggestedRetryable: false,
      values,
      overrideCondition: renderCondition(SETTLED_CONDITION, values),
    };
  }

  if (draft === null) {
    draft = {
      stage: exchange.stageReached,
      outcome: "failed",
      cause: "unknown",
      suggestedRetryable: false,
      values,
      overrideCondition: null,
    };
  }

  if (evidence.accountRole === null && evidence.account !== null) {
    evidence.accountRole = roleFor(evidence.account, requirements?.payTo ?? null);
  }

  const template = draft.cause === null ? SETTLED_CONDITION : CAUSE_TABLE[draft.cause].condition;
  const rendered = draft.overrideCondition ?? renderCondition(template, draft.values);
  const condition = isConditionShaped(rendered)
    ? rendered
    : renderCondition(CAUSE_TABLE.unknown.condition, draft.values);

  const retryable = resolveRetryable({
    suggested: draft.suggestedRetryable,
    outcome: draft.outcome,
    settlement,
    hashPresent,
  });

  return {
    traceId: exchange.traceId,
    stage: draft.stage,
    outcome: draft.outcome,
    cause: draft.cause,
    retryable,
    condition,
    evidence,
    transaction: hash,
    explorerUrl: explorerUrlFor(hash, values.network ?? null),
    durationMs: elapsedMs(startedAt),
    settlement,
  };
}
