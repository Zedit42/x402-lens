/**
 * Client-side refusals the official client raises as a plain `Error`.
 *
 * `@x402/stellar` 2.34.0 has three typed error classes — `SimulationFailedError`,
 * `TrustlineMissingError`, `InsufficientBalanceError` — and those are matched by
 * `name` in diagnose.ts. Everything else the client refuses arrives from
 * `@x402/core` as an untyped `Error` with no `name` of its own, so the only
 * discriminator left is the message text.
 *
 * That makes this file a version-bound text match, and it is recorded as a
 * deviation in docs/SDK_NOTES.md §13: a future SDK that rewords these sentences
 * silently drops back to `unknown`, which is the safe direction (no account-level
 * cause is asserted) rather than a wrong one.
 */

/**
 * Every spend-controls refusal shares this prefix.
 *
 * Provenance, `@x402/core` 2.34.0, `dist/cjs/client/index.js`:
 *
 *  - line 672 — throw at 671, the `allowedAssets` filter:
 *      "All payment requirements were rejected by spendControls: only default
 *       assets or entries in spendControls.allowedAssets are allowed. …"
 *  - line 717 — throw at 716, a per-asset atomic cap:
 *      "All payment requirements were rejected by spendControls.allowedAssets
 *       maxAmountPerPayment. Raise the per-asset cap, …"
 *  - line 721 — throw at 720, the top-level USD cap:
 *      "All payment requirements were rejected by spendControls.maxAmountPerPayment
 *       (…). Raise maxAmountPerPayment, set it to false to disable, …"
 *
 * The two named in the build decision are 717 and 721; 672 is the sibling
 * refusal from the same function and is matched by the same prefix.
 */
export const SPEND_CONTROLS_PREFIX = "All payment requirements were rejected by spendControls";

/**
 * Whether a client exception message is a spend-controls refusal.
 *
 * @param name - `error.name` of the thrown value.
 * @param message - `error.message` of the thrown value.
 * @returns True only for an untyped `Error` whose message carries the prefix.
 */
export function isSpendControlsRejection(name: string, message: string): boolean {
  return name === "Error" && message.includes(SPEND_CONTROLS_PREFIX);
}
