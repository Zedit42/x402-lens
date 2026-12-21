/**
 * The declarative ruleset: cause -> stage / outcome / default retryable / condition.
 *
 * This file is data. Control flow lives in diagnose.ts and retryable.ts so that a
 * new cause is a table row, not a new branch.
 *
 * Every row's `condition` is a template. `renderCondition` fills it from evidence
 * and every rendered instance is checked with isConditionShaped() in the tests,
 * because the contract says a condition states what must be true.
 */

import type { Cause, Outcome, Stage } from "./types.js";

/** One row of the cause table. */
export interface CauseRule {
  /** Default lifecycle stage this cause is attributed to. */
  stage: Stage;
  /** Outcome this cause implies once it is established. */
  outcome: Outcome;
  /**
   * What the table offers for `retryable` before any gate is applied.
   *
   * This value is a suggestion, not the answer: diagnose() never assigns
   * `retryable` directly. Every result passes through resolveRetryable(), which
   * can only lower it (to false) when a settlement is unresolved.
   */
  retryable: boolean;
  /** Condition template. Placeholders are filled by renderCondition(). */
  condition: string;
}

/**
 * The cause table, one row per member of the closed Cause set.
 *
 * Spec sources: BUILD_SPEC.md §5 (Cause union, retryable bullets) and §6 (failure
 * taxonomy table). Where the spec and @x402/stellar 2.34.0 disagree, the
 * disagreement is recorded in docs/SDK_NOTES.md, not silently resolved here.
 */
export const CAUSE_TABLE: Readonly<Record<Cause, CauseRule>> = {
  account_not_found: {
    stage: "verify",
    outcome: "failed",
    retryable: false,
    condition:
      "The payer account {account} does not exist on the ledger, so nothing can authorize a transfer from it.",
  },
  account_unfunded: {
    stage: "verify",
    outcome: "failed",
    retryable: false,
    condition:
      "The payer account {account} exists but holds no native balance, so it cannot cover the reserve its entries require.",
  },
  no_trustline: {
    stage: "verify",
    outcome: "failed",
    retryable: false,
    condition:
      "The account {account} holds no trustline for {asset}, so it cannot receive or spend that asset.",
  },
  insufficient_balance: {
    stage: "verify",
    outcome: "failed",
    retryable: false,
    condition:
      "The balance of {account} in {asset} is below the {amount} stroops the payment requires, so the transfer cannot be funded.",
  },
  asset_mismatch: {
    stage: "verify",
    outcome: "failed",
    retryable: false,
    condition:
      "The asset named in the payment payload differs from {asset} published in the 402 requirements, so the transfer would move a different token.",
  },
  network_mismatch: {
    stage: "verify",
    outcome: "failed",
    retryable: false,
    condition:
      "The network named in the request differs from {network} served by the facilitator, so the payment cannot be verified there.",
  },
  amount_mismatch: {
    stage: "verify",
    outcome: "failed",
    retryable: false,
    condition:
      "The amount in the payment payload differs from the {amount} stroops published in the 402 requirements, so the transfer would not satisfy the price.",
  },
  auth_entry_expired: {
    stage: "confirm",
    outcome: "failed",
    retryable: true,
    condition:
      "The ledger bound of the signed authorization entry has already passed, so a freshly signed entry is needed before the payment can settle.",
  },
  auth_entry_mismatch: {
    stage: "verify",
    outcome: "failed",
    retryable: false,
    condition:
      "The authorization entry does not match the payment sent for verification, so that signature cannot authorize this transfer.",
  },
  spend_cap_exceeded: {
    stage: "verify",
    outcome: "failed",
    retryable: false,
    condition:
      "The payment amount is above the spending cap enforced for {asset}, so the transfer is refused before any authorization is produced.",
  },
  payment_response_missing: {
    stage: "deliver",
    outcome: "failed",
    retryable: false,
    condition:
      "The resource server answered 402 without a payment response header, so the outcome of any settlement attempt is not observable from the response.",
  },
  facilitator_rejected: {
    stage: "verify",
    outcome: "failed",
    retryable: false,
    condition:
      "The facilitator declined the payment payload it was sent, so nothing was broadcast and its reason string is the only record of the refusal.",
  },
  facilitator_unreachable: {
    stage: "verify",
    outcome: "failed",
    retryable: true,
    condition:
      "The facilitator endpoint did not answer within the configured timeout, so no verdict on this payment was received.",
  },
  settlement_pending: {
    stage: "confirm",
    outcome: "settlement_pending",
    retryable: false,
    condition:
      "The ledger has not yet settled a final state for transaction {hash}, so the outcome is unknown until that hash resolves.",
  },
  unknown: {
    stage: "verify",
    outcome: "failed",
    retryable: false,
    condition:
      "The observed reason is not one this tool recognises, so no specific cause is attributed until ledger evidence disambiguates it.",
  },
};

/**
 * The causes the spec itself calls retryable in the §5 bullets.
 *
 * Quoted from BUILD_SPEC.md lines 133-134:
 *   "- `settlement_pending` is retryable. Wait and re-check."
 *   "- `facilitator_unreachable` is retryable."
 * and line 160 (taxonomy): "| Auth entry ledger bound already passed |
 * `auth_entry_expired` | yes, after re-signing |".
 *
 * Three causes by the spec's own wording. `settlement_pending` is declared here
 * for completeness of the spec's list but the table offers retryable: false for
 * it, because the lens reports pending settlements as not retryable
 * (docs/SDK_NOTES.md §8). See SPEC_RETRYABLE_DISAGREEMENT.
 */
export const SPEC_RETRYABLE_CAUSES = [
  "settlement_pending",
  "facilitator_unreachable",
  "auth_entry_expired",
] as const satisfies readonly Cause[];

/**
 * Causes the table marks retryable: true.
 *
 * Differs from SPEC_RETRYABLE_CAUSES by exactly one member, deliberately.
 */
export const TABLE_RETRYABLE_CAUSES = (Object.keys(CAUSE_TABLE) as Cause[]).filter(
  (cause) => CAUSE_TABLE[cause].retryable,
);

/**
 * Facilitator reason strings observed in @x402/stellar 2.34.0, mapped to a cause.
 *
 * Every key below was read out of the installed package; the list is the
 * complete set of reason literals in 2.34.0. A string that is not a key here is
 * `cause: "unknown"` and is preserved verbatim in Evidence.facilitatorReason.
 */
export const CODE_TO_CAUSE: Readonly<Record<string, Cause>> = {
  invalid_x402_version: "facilitator_rejected",
  unsupported_scheme: "facilitator_rejected",
  network_mismatch: "network_mismatch",
  invalid_network: "network_mismatch",
  invalid_exact_stellar_payload_malformed: "facilitator_rejected",
  invalid_exact_stellar_payload_wrong_operation: "facilitator_rejected",
  invalid_exact_stellar_payload_unsafe_tx_or_op_source: "facilitator_rejected",
  invalid_exact_stellar_payload_facilitator_is_payer: "facilitator_rejected",
  invalid_exact_stellar_payload_wrong_recipient: "facilitator_rejected",
  invalid_exact_stellar_payload_wrong_asset: "asset_mismatch",
  invalid_exact_stellar_payload_wrong_function_name: "facilitator_rejected",
  invalid_exact_stellar_payload_wrong_amount: "amount_mismatch",
  invalid_exact_stellar_payload_simulation_failed: "unknown",
  invalid_exact_stellar_payload_fee_exceeds_maximum: "facilitator_rejected",
  invalid_exact_stellar_payload_facilitator_in_auth: "facilitator_rejected",
  invalid_exact_stellar_payload_has_subinvocations: "facilitator_rejected",
  invalid_exact_stellar_payload_multiple_transfers: "facilitator_rejected",
  invalid_exact_stellar_payload_no_auth_entries: "facilitator_rejected",
  invalid_exact_stellar_payload_no_transfer_events: "facilitator_rejected",
  invalid_exact_stellar_payload_event_missing_contract_id: "facilitator_rejected",
  invalid_exact_stellar_payload_event_not_transfer: "facilitator_rejected",
  invalid_exact_stellar_payload_event_wrong_asset: "asset_mismatch",
  invalid_exact_stellar_payload_event_wrong_from: "facilitator_rejected",
  invalid_exact_stellar_payload_event_wrong_to: "facilitator_rejected",
  invalid_exact_stellar_payload_event_wrong_amount: "amount_mismatch",
  invalid_exact_stellar_payload_unsupported_credential_type: "facilitator_rejected",
  invalid_exact_stellar_payload_missing_payer_signature: "facilitator_rejected",
  invalid_exact_stellar_payload_unexpected_pending_signatures: "facilitator_rejected",
  invalid_exact_stellar_signature_expiration_too_far: "facilitator_rejected",
  settle_exact_stellar_signer_selection_failed: "facilitator_rejected",
  settle_exact_stellar_transaction_signing_failed: "facilitator_rejected",
  settle_exact_stellar_fee_bump_signing_failed: "facilitator_rejected",
  settle_exact_stellar_transaction_submission_failed: "facilitator_rejected",
  settle_exact_stellar_transaction_submission_retryable: "facilitator_unreachable",
  settle_exact_stellar_transaction_failed: "settlement_pending",
  unexpected_settle_error: "settlement_pending",
  unexpected_verify_error: "facilitator_rejected",
  verification_failed: "facilitator_rejected",
};

/**
 * The condition reported when the ledger confirmed a payment the facilitator
 * called failed.
 *
 * That outcome is a reconciliation result, not a failure: `cause` is null and
 * the diagnosis carries `outcome: "ok"`. The sentence therefore lives here as a
 * constant rather than as a row of the cause table, because the cause table has
 * one row per member of the closed Cause set and this is not a member of it.
 */
export const LEDGER_SUCCESS_OVERRIDE_CONDITION =
  "The ledger recorded transaction {hash} as successful while the facilitator reported failure, so the payment was made and no further attempt is owed.";

/**
 * The condition reported on a success that carried no hash to reconcile.
 *
 * Rendered into a diagnosis with `outcome: "ok"` and `cause: null`.
 */
export const SETTLED_CONDITION =
  "The payment settled and the ledger recorded the transaction as successful, so no failure condition applies.";

/**
 * Codes whose cause depends on a ledger read rather than on the code itself.
 *
 * `simulation_failed` covers both a missing trustline and an empty balance in
 * 2.34.0, so its cause comes from probes or it stays `unknown`. The two settle
 * codes below carry a transaction hash, and a hash means the code is a claim
 * until the ledger answers (docs/SDK_NOTES.md §3).
 */
export const PROBE_DEPENDENT_CODES: readonly string[] = [
  "invalid_exact_stellar_payload_simulation_failed",
  "settle_exact_stellar_transaction_failed",
  "unexpected_settle_error",
];

/**
 * The one code whose retryability the facilitator states itself in `extra`.
 *
 * `settle_exact_stellar_transaction_submission_retryable` means Soroban RPC
 * answered TRY_AGAIN_LATER, and 2.34.0 sets `extra.retryable` to the same
 * boolean. `transaction` is "" in that shape, so nothing is in flight.
 */
export const SUBMISSION_RETRYABLE_CODE = "settle_exact_stellar_transaction_submission_retryable";

/**
 * Cause the facilitator's transient refusal maps to.
 *
 * Spec 5's closed set has no member for "Soroban RPC answered TRY_AGAIN_LATER".
 * `facilitator_unreachable` is the nearest spec member: the submission was not
 * accepted and did not become a fact about the accounts, which is what the
 * spec's taxonomy means by unreachable (BUILD_SPEC.md:162, "Facilitator timed
 * out or connection refused | `facilitator_unreachable` | yes"). This mapping
 * is OUR choice, not the spec's or the SDK's, and the raw code stays verbatim in
 * Evidence.facilitatorReason. See docs/SDK_NOTES.md 11.
 */
export const SUBMISSION_RETRYABLE_CAUSE = "facilitator_unreachable" as const;

/** Values substituted into a condition template. */
export interface ConditionValues {
  /** Account the finding concerns, when known. */
  account?: string | null;
  /** Asset contract address, when known. */
  asset?: string | null;
  /** Requested amount in stroops, when known. */
  amount?: string | null;
  /** CAIP-2 network, when known. */
  network?: string | null;
  /** Transaction hash, when one was broadcast. */
  hash?: string | null;
}

/**
 * Fills a condition template with known values.
 *
 * @param template - Condition text with `{account}`, `{asset}`, `{amount}`,
 * `{network}` and `{hash}` placeholders.
 * @param values - The values to substitute. Missing values become the phrase
 * "an unknown account" (and equivalents) rather than an empty string, so the
 * rendered sentence stays readable and stays free of punctuation-shaped code.
 * @returns The rendered condition sentence.
 *
 * Words are inserted only where the template asks for them, so any amount of
 * caller-controlled text can change an address inside the sentence and nothing
 * else. Escaping for display happens in the UI, not here.
 */
export function renderCondition(template: string, values: ConditionValues): string {
  const fill: Record<string, string> = {
    account: values.account ?? "an unknown account",
    asset: values.asset ?? "an unknown asset",
    amount: values.amount ?? "an unknown amount of",
    network: values.network ?? "an unknown network",
    hash: values.hash ?? "an unknown transaction",
  };
  return template.replace(
    /\{(account|asset|amount|network|hash)\}/g,
    (_m, key: string) => fill[key] ?? "",
  );
}
