/**
 * How a facilitator reply turns into a SettlementResolution.
 *
 * A hash from the facilitator is a claim, not a result (docs/SDK_NOTES.md §3).
 * When the caller has already reconciled the hash against the ledger it passes a
 * SettlementResolution in; when it has not, the resolution is derived from the
 * reply alone, and a non-empty hash is then treated as **unresolved**. That
 * default is what makes the uncertainty gate fire without the caller having to
 * remember to ask for it.
 */

import type { FacilitatorReplyInput, SettlementResolution } from "./types.js";

/**
 * Extracts the transaction hash from a reply, or null.
 *
 * @param reply - A verify or settle reply, or null.
 * @returns The trimmed hash when the reply carried a non-empty one, else null.
 * An empty string in `transaction` means nothing was broadcast (it is what
 * 2.34.0 returns for the submission-retryable shape), and it is normalised to null.
 */
export function hashOf(reply: FacilitatorReplyInput | null): string | null {
  const raw = reply?.transaction;
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length === 0 ? null : trimmed;
}

/**
 * Builds the settlement resolution a diagnosis should use.
 *
 * @param reply - The facilitator reply, when one arrived.
 * @param supplied - A resolution the caller already computed, when it has one.
 * @returns The supplied resolution unchanged when present; otherwise a derived
 * one in which a present hash is unresolved unless the facilitator itself
 * reported success.
 *
 * The derived value follows the rule in types.ts: the facilitator is an accepted
 * source of a final state only when it said the settlement succeeded. A failure
 * reply that carries a hash — including `settle_exact_stellar_transaction_failed`
 * and `unexpected_settle_error` — is left unresolved, because 2.34.0 returns the
 * same shape for a transaction the ledger rejected and one that is still pending.
 */
export function effectiveSettlement(
  reply: FacilitatorReplyInput | null,
  supplied: SettlementResolution | null,
): SettlementResolution {
  if (supplied !== null) {
    return supplied;
  }
  const hash = hashOf(reply);
  if (hash === null) {
    return { hash: null, resolved: false, resolvedBy: "absent", ledgerOutcome: null };
  }
  if (reply?.success === true) {
    return { hash, resolved: true, resolvedBy: "facilitator", ledgerOutcome: null };
  }
  return { hash, resolved: false, resolvedBy: "absent", ledgerOutcome: null };
}
