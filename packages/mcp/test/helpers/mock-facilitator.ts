/**
 * A facilitator stand-in that dispatches on the endpoint in the URL.
 *
 * Same three rules the probe mocks follow, for the same reason: a mock that
 * answers everything with one canned reply hides mistakes.
 *
 *  - `/verify` and `/settle` have separate handlers and separate bodies, so a
 *    tool that called the wrong endpoint gets the wrong shape and fails.
 *  - An unregistered endpoint throws rather than answering with an empty body.
 *  - Every call is counted, so a test can assert that the lens made exactly one
 *    call, and that the happy path made none.
 */

/** A recorded call, with what was sent. */
export interface ForwardCall {
  url: string;
  body: { x402Version?: unknown; paymentPayload?: unknown; paymentRequirements?: unknown };
}

/** A facilitator transport plus the record of what was asked of it. */
export interface MockFacilitator {
  fetch: typeof fetch;
  counts: Record<string, number>;
  calls: ForwardCall[];
  unexpected: string[];
  totalCalls(): number;
}

/** The two endpoints a facilitator answers. */
export type MockEndpoint = "verify" | "settle";

/** A handler for one endpoint: the request body in, a Response out. */
export type EndpointHandler = (call: ForwardCall) => Response | Promise<Response>;

/** A JSON reply from a facilitator. */
export function jsonReply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Builds a facilitator transport from per-endpoint handlers.
 *
 * @param handlers - One handler per endpoint the test expects to be called.
 */
export function mockFacilitator(handlers: Partial<Record<MockEndpoint, EndpointHandler>> = {}) {
  const counts: Record<string, number> = {};
  const calls: ForwardCall[] = [];
  const unexpected: string[] = [];

  const fetchImpl = (async (input: unknown, init?: unknown): Promise<Response> => {
    const url = typeof input === "string" ? input : String(input);
    const endpoint = url.slice(url.lastIndexOf("/") + 1);
    const request = init as { body?: unknown } | undefined;
    const parsed = JSON.parse(
      typeof request?.body === "string" ? request.body : "{}",
    ) as ForwardCall["body"];
    calls.push({ url, body: parsed });
    counts[endpoint] = (counts[endpoint] ?? 0) + 1;

    const handler = handlers[endpoint as MockEndpoint];
    if (handler === undefined) {
      unexpected.push(endpoint);
      throw new Error(`mock facilitator: unexpected endpoint ${JSON.stringify(endpoint)}`);
    }
    return await handler({ url, body: parsed });
  }) as unknown as typeof fetch;

  const transport: MockFacilitator = {
    fetch: fetchImpl,
    counts,
    calls,
    unexpected,
    totalCalls: () => calls.length,
  };
  return transport;
}

/** The settle reply for a payment the ledger settled. */
export function settledReply(overrides: Record<string, unknown> = {}) {
  return jsonReply({
    success: true,
    transaction: "b".repeat(64),
    network: "stellar:testnet",
    payer: "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H",
    ...overrides,
  });
}

/** A settle reply that carries a hash but no verdict: the pending shape. */
export function pendingReply(overrides: Record<string, unknown> = {}) {
  return jsonReply({
    success: false,
    errorReason: "settle_exact_stellar_transaction_failed",
    errorMessage: "settlement did not confirm in time",
    transaction: "c".repeat(64),
    network: "stellar:testnet",
    payer: "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H",
    ...overrides,
  });
}

/** The payload and requirements a real 402 would have produced. */
export const PAYMENT_PAYLOAD = {
  x402Version: 2,
  accepted: { scheme: "exact", network: "stellar:testnet" },
  payload: { transaction: "AAAA==" },
};

/** The requirements that payload answers. */
export const PAYMENT_REQUIREMENTS = {
  scheme: "exact",
  network: "stellar:testnet",
  amount: "100000",
  asset: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  payTo: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
};

/** The parsed requirements view the diagnosis carries. */
export const PARSED_REQUIREMENTS = {
  amount: "100000",
  assetCode: "USDC",
  asset: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  payTo: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
  network: "stellar:testnet",
  payer: "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H",
};
