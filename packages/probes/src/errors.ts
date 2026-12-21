/**
 * The one way a probe says "I do not know".
 *
 * A probe that fails — timeout, HTTP error, malformed JSON, a diagnostic
 * message we cannot read — must never be reported as a fact about an account.
 * Callers of `readAccount` either get a snapshot they can trust or this error;
 * there is no third, half-filled answer.
 */
export class ProbeIndeterminateError extends Error {
  /** The raw reason, verbatim, for the evidence. Never interpreted. */
  readonly reason: string;

  constructor(reason: string) {
    super(reason);
    this.name = "ProbeIndeterminateError";
    this.reason = reason;
  }
}
