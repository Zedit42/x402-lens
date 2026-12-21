/**
 * The single place `retryable` is decided.
 *
 * `retryable` is the field an agent branches on, and it is the field most easily
 * made dangerous: a boolean that says "try another payment" while a broadcast
 * transaction may still settle invites paying one debt twice. So the rule is not
 * derived from the cause table alone. The table offers a suggestion, and this
 * function can only lower it.
 *
 * diagnose() communicates its suggestion here and nowhere else assigns the value.
 */

import type { Outcome, SettlementResolution } from "./types.js";

/** Everything resolveRetryable is allowed to consider. */
export interface RetryableInput {
  /** What the cause table suggested for this cause. */
  suggested: boolean;
  /** The outcome decided for this diagnosis, before the gate is applied. */
  outcome: Outcome;
  /** How the broadcast hash was reconciled. */
  settlement: SettlementResolution;
  /** True when the reply carried a non-empty transaction hash. */
  hashPresent: boolean;
}

/**
 * Renders the final `retryable` value for a diagnosis.
 *
 * @param input - The table's suggestion plus the settlement state.
 * @returns False whenever a transaction hash is in flight and unresolved, or
 * whenever the outcome is `pending`; otherwise the suggestion, unchanged.
 *
 * Two invariants hold by construction, and are asserted by a property test over
 * the full input cross-product:
 *
 *  1. `outcome === "settlement_pending"` implies `retryable === false`.
 *  2. a present, unresolved hash implies `retryable === false`.
 *
 * This function never raises the suggestion. It has no branch that returns true
 * for a cause the table marked false.
 */
export function resolveRetryable(input: RetryableInput): boolean {
  if (input.outcome === "settlement_pending") {
    return false;
  }
  if (input.hashPresent && input.settlement.resolved !== true) {
    return false;
  }
  return input.suggested;
}
