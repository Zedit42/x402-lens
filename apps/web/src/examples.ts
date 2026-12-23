/**
 * The examples the page offers, and the arranged header that goes with one.
 *
 * All four hashes are real testnet transactions, checked against Horizon when
 * they were collected. Their labels say exactly what they are and no more:
 *
 *  - `7eb6…` is a contract call to `trade`, not a transfer: the negative
 *    example, and the page says it does not look like an x402 payment;
 *  - `e142…` is the one transaction with the x402 exact shape: a SEP-41
 *    `transfer(from, to, amount)` whose payer does not source the transaction,
 *    whose authorization entry names the payer, and whose root invocation has
 *    no sub-invocations. That is the shape the facilitator's own verification
 *    checks — nothing more. Matching it does not confirm an x402 payment was
 *    made;
 *  - `8eaa…` and `b186…` are SEP-41 transfers whose payer IS the transaction's
 *    own source and whose authorization entry is `source_account`. A facilitator
 *    builds the settlement transaction from its own account and the payer only
 *    authorizes the invocation, so neither has the x402 shape. They are kept as
 *    the negative shape examples: "transfer, not x402-shaped".
 *
 * The ledger case (facilitator reported failure, ledger recorded success) needs
 * a receipt to compare against. No such receipt was captured from a real
 * facilitator — one was not observed for this transaction — so the one offered
 * here is ARRANGED: constructed by hand for the demo. It is labelled arranged
 * everywhere it appears and the label is applied only to the example button,
 * never to a value a user pastes.
 *
 * The arranged receipt goes with `e142…`, the transaction with the x402 shape:
 * the banner and the six-stage pipeline can both be shown there, and everything
 * except the receipt is the chain's own data.
 *
 * The last example is the one payment this repository made itself: a real x402
 * `exact` payment on testnet, settled once through the public x402.org
 * facilitator by `examples/pay` with a throwaway in-memory key. It is the only
 * example whose payer and payee are ours, and the page says so. It also has the
 * four-condition x402 shape, which makes it the one example where the shape
 * verdict and the payment itself agree.
 */

/** One example the page links to. */
export interface Example {
  /** The transaction hash. */
  hash: string;
  /** The short label under the link. */
  label: string;
  /** The badge next to it: what kind of evidence this is. */
  tag: string;
  /** Whether a receipt goes with it (the arranged one). */
  arrangedHeader: boolean;
  /**
   * Whether this payment was made by this repository rather than by a stranger.
   *
   * True for one example only: the testnet payment `examples/pay` settled. The
   * page names it as ours, because a label that reads like a fact about someone
   * else's payment must not be printed about our own.
   */
  ours: boolean;
}

/** The transaction that has the x402 exact shape, and carries the arranged receipt. */
export const X402_SHAPED_HASH = "e1428dc4e464e8dd7197b74e998a2c57745d70b690363824b1eb8fa16ef07cb2";

/** The payment this repository made itself, on testnet, through `examples/pay`. */
export const OUR_PAYMENT_HASH = "f50379e33c3a3d25230cf111caa2d3712c017de12f5a667a061760f8b9f99df7";

/** The examples, in the order the page lists them. */
export const EXAMPLES: readonly Example[] = [
  {
    hash: "7eb6ac0c795412c6497f7b334ec72fecdfc500a55e01313fca94694e01cf095d",
    label: "contract call trade",
    tag: "not an x402 payment",
    arrangedHeader: false,
    ours: false,
  },
  {
    hash: X402_SHAPED_HASH,
    label: "SEP-41 transfer, payer authorized",
    tag: "x402 shape",
    arrangedHeader: true,
    ours: false,
  },
  {
    hash: "8eaa21fb1f8dd0cebeb05bccfdc17ab2a6afdee3093804f54f6771f372530d8c",
    label: "SEP-41 transfer, payer sent it",
    tag: "transfer, not x402-shaped",
    arrangedHeader: false,
    ours: false,
  },
  {
    hash: "b186caccbd4941c971442337aab30e0264f432862a1c9e1a695e36ffbfba5aef",
    label: "SEP-41 transfer, fee bump, payer sent it",
    tag: "transfer, not x402-shaped",
    arrangedHeader: false,
    ours: false,
  },
  {
    hash: OUR_PAYMENT_HASH,
    label: "XLM transfer we paid ourselves, settled through the facilitator",
    tag: "ours, a real x402 payment",
    arrangedHeader: false,
    ours: true,
  },
];

/**
 * The arranged receipt for the ledger case: `success: false` with
 * `settle_exact_stellar_transaction_failed`, for the transaction above, which
 * the testnet ledger recorded as successful (ledger 6389637).
 *
 * The reply is constructed — no facilitator is known to have reported a failure
 * for this transaction — and the transaction, its accounts and its amount are
 * the ledger's own. It is offered only behind the example button, which says
 * "arranged": a value a user pastes is never labelled that way.
 */
export const ARRANGED_HEADER_VALUE =
  "eyJzdWNjZXNzIjpmYWxzZSwidHJhbnNhY3Rpb24iOiJlMTQyOGRjNGU0NjRlOGRkNzE5N2I3NGU5OThhMmM1Nzc0NWQ3MGI2OTAzNjM4MjRiMWViOGZhMTZlZjA3Y2IyIiwibmV0d29yayI6InN0ZWxsYXI6dGVzdG5ldCIsInBheWVyIjoiR0FVVlJQS1BRQkwyUzY0SlMzMk0zRTJSWklYUENUNVhOSUtaUjJHRVlIVEhHNVZJRUdDN0dXR08iLCJlcnJvclJlYXNvbiI6InNldHRsZV9leGFjdF9zdGVsbGFyX3RyYW5zYWN0aW9uX2ZhaWxlZCJ9";

/** The arranged header as it would appear on the wire, name and value. */
export const ARRANGED_HEADER_LINE = `PAYMENT-RESPONSE: ${ARRANGED_HEADER_VALUE}`;
