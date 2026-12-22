/**
 * The examples the page offers, and the arranged header that goes with one.
 *
 * All three hashes are real testnet transactions, checked against Horizon when
 * they were collected. Their labels say exactly what they are and no more:
 *
 *  - `7eb6…` is a contract call to `trade`, not a transfer: it is the negative
 *    example, and the page says it does not look like an x402 payment;
 *  - `8eaa…` and `b186…` match the SEP-41 `transfer(from, to, amount)` shape
 *    without a fee bump and with one. Matching a shape is not evidence that an
 *    x402 payment was made, and the page says so.
 *
 * The ledger case (facilitator reported failure, ledger recorded success) needs
 * a receipt to compare against. No such receipt was captured from a real
 * facilitator, so the one offered here is ARRANGED: constructed by hand for the
 * demo. It is labelled arranged everywhere it appears and the label is applied
 * only to the example button, never to a value a user pastes.
 *
 * The arranged receipt goes with `8eaa…`, the transfer, not with `7eb6…`: the
 * ledger case in `examples/broken` used `7eb6…` because its reply was arranged
 * too, but `7eb6…` is a `trade` call, so the web page cannot diagnose it and
 * would have no pipeline to show beside the banner. `8eaa…` is a real SEP-41
 * transfer with real accounts and a real amount, so the banner and the pipeline
 * can both be shown, and everything except the receipt is the chain's own data.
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
}

/** The three examples, in the order the page lists them. */
export const EXAMPLES: readonly Example[] = [
  {
    hash: "7eb6ac0c795412c6497f7b334ec72fecdfc500a55e01313fca94694e01cf095d",
    label: "contract call trade",
    tag: "not an x402 payment",
    arrangedHeader: false,
  },
  {
    hash: "8eaa21fb1f8dd0cebeb05bccfdc17ab2a6afdee3093804f54f6771f372530d8c",
    label: "SEP-41 transfer",
    tag: "shape only",
    arrangedHeader: true,
  },
  {
    hash: "b186caccbd4941c971442337aab30e0264f432862a1c9e1a695e36ffbfba5aef",
    label: "SEP-41 transfer, fee bump",
    tag: "shape only",
    arrangedHeader: false,
  },
];

/**
 * The arranged receipt for the ledger case: `success: false` with
 * `settle_exact_stellar_transaction_failed`, for the transfer above, which the
 * testnet ledger recorded as successful (ledger 6384091).
 *
 * The reply is constructed; the transaction, its accounts and its amount are
 * the ledger's own. It is offered only behind the example button, which says
 * "arranged" — a value a user pastes is never labelled that way, because a
 * pasted value is theirs and this one is ours.
 */
export const ARRANGED_HEADER_VALUE =
  "eyJzdWNjZXNzIjpmYWxzZSwidHJhbnNhY3Rpb24iOiI4ZWFhMjFmYjFmOGRkMGNlYmViMDViY2NmZGMxN2FiMmE2YWZkZWUzMDkzODA0ZjU0ZjY3NzFmMzcyNTMwZDhjIiwibmV0d29yayI6InN0ZWxsYXI6dGVzdG5ldCIsInBheWVyIjoiR0M0QUhUN09KNElYMkdYT1RQSUhCV0lRTFE0SkZJRVBaNFpDSUczRFpSTzdQWDJWSk1YVVZOU0EiLCJlcnJvclJlYXNvbiI6InNldHRsZV9leGFjdF9zdGVsbGFyX3RyYW5zYWN0aW9uX2ZhaWxlZCJ9";

/** The arranged header as it would appear on the wire, name and value. */
export const ARRANGED_HEADER_LINE = `PAYMENT-RESPONSE: ${ARRANGED_HEADER_VALUE}`;
