/**
 * The wording the UI uses for an outcome and for `retryable`.
 *
 * Both are words, not only colours: a `settlement_pending` payment must never
 * read as a failed one, and `retryable` must be legible without relying on a
 * colour cue. The strings live here so the local explorer and the public web
 * explorer say exactly the same thing about the same diagnosis.
 */

import type { Diagnosis } from "@x402-lens/core";

/**
 * How one outcome is written in the UI.
 *
 * The wording, not only the colour, has to distinguish the three outcomes: a
 * `settlement_pending` payment must not read as a failed one. `failed` is
 * "failed", `ok` is "settled", `settlement_pending` is "pending — not settled
 * yet", and the spec's own term is kept next to it.
 */
export function outcomeLabel(outcome: Diagnosis["outcome"]): string {
  switch (outcome) {
    case "ok":
      return "ok — settled";
    case "failed":
      return "failed";
    case "settlement_pending":
      return "settlement_pending — not settled yet";
  }
}

/** The badge class an outcome maps to. */
export function outcomeKind(outcome: Diagnosis["outcome"]): string {
  switch (outcome) {
    case "ok":
      return "ok";
    case "failed":
      return "failed";
    case "settlement_pending":
      return "pending";
  }
}

/** How `retryable` is written: the word, not just a colour. */
export function retryableLabel(retryable: boolean): string {
  return retryable ? "retryable: yes" : "retryable: no";
}
