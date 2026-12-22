/**
 * The only network this page does: ordinary GETs against public Horizon.
 *
 * Two endpoints are used and nothing else:
 *
 *   https://horizon-testnet.stellar.org/transactions/<hash>
 *   https://horizon.stellar.org/transactions/<hash>
 *
 * A hash is looked up on testnet first and on mainnet when testnet does not
 * know it, and the page says which one answered. Both calls carry a 3-second
 * AbortController deadline, so a hanging endpoint cannot leave the page
 * spinning, and every failure mode is reported as one of "not found" or
 * "indeterminate" — never as a failed payment: a timeout says nothing about
 * whether the payment happened.
 */

/** The two Horizon origins this page may talk to. */
export const HORIZON_ORIGINS = {
  testnet: "https://horizon-testnet.stellar.org",
  mainnet: "https://horizon.stellar.org",
} as const;

/** Which network a lookup landed on. */
export type HorizonNetwork = keyof typeof HORIZON_ORIGINS;

/** How long a Horizon request may take, in milliseconds. */
export const HORIZON_TIMEOUT_MS = 3000;

/** The fields the page reads off a Horizon transaction record. */
export interface HorizonTransaction {
  hash: string;
  successful: boolean;
  ledger: number;
  createdAt: string;
  envelopeXdr: string;
  resultXdr: string;
  sourceAccount: string;
  feeAccount: string;
  feeCharged: string;
  maxFee: string;
  operationCount: number;
}

/** The result of a lookup across the two networks. */
export type LookupResult =
  | { kind: "found"; network: HorizonNetwork; transaction: HorizonTransaction }
  | { kind: "not_found" }
  | { kind: "indeterminate"; reason: string };

/** The transaction shape Horizon returns, as far as it is used here. */
interface HorizonRecord {
  hash?: string;
  id?: string;
  successful?: boolean;
  ledger?: number;
  created_at?: string;
  envelope_xdr?: string;
  result_xdr?: string;
  source_account?: string;
  fee_account?: string;
  fee_charged?: string;
  max_fee?: string;
  operation_count?: number;
}

/** The fetch shape this module uses, injectable for tests. */
export type FetchLike = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

/** One GET with a hard deadline, never throwing. */
async function get(
  url: string,
  fetchImpl: FetchLike,
): Promise<
  { kind: "ok"; body: string } | { kind: "not_found" } | { kind: "error"; reason: string }
> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, HORIZON_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, { signal: controller.signal });
    if (response.status === 404) {
      return { kind: "not_found" };
    }
    if (!response.ok) {
      return { kind: "error", reason: `Horizon answered ${String(response.status)}` };
    }
    return { kind: "ok", body: await response.text() };
  } catch (error) {
    const aborted = controller.signal.aborted;
    return {
      kind: "error",
      reason: aborted
        ? `no answer from Horizon within ${String(HORIZON_TIMEOUT_MS / 1000)}s`
        : `the request to Horizon failed: ${error instanceof Error ? error.message : String(error)}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Turns a Horizon JSON body into the record the page uses, or null. */
function parseRecord(body: string): HorizonTransaction | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) {
    return null;
  }
  const r = parsed as HorizonRecord;
  if (
    typeof r.hash !== "string" ||
    typeof r.successful !== "boolean" ||
    typeof r.ledger !== "number" ||
    typeof r.envelope_xdr !== "string"
  ) {
    return null;
  }
  return {
    hash: r.hash,
    successful: r.successful,
    ledger: r.ledger,
    createdAt: typeof r.created_at === "string" ? r.created_at : "",
    envelopeXdr: r.envelope_xdr,
    resultXdr: typeof r.result_xdr === "string" ? r.result_xdr : "",
    sourceAccount: typeof r.source_account === "string" ? r.source_account : "",
    feeAccount: typeof r.fee_account === "string" ? r.fee_account : "",
    feeCharged: typeof r.fee_charged === "string" ? r.fee_charged : "",
    maxFee: typeof r.max_fee === "string" ? r.max_fee : "",
    operationCount: typeof r.operation_count === "number" ? r.operation_count : 0,
  };
}

/**
 * Looks a hash up on testnet, then on mainnet.
 *
 * @param hash - A validated 64-character hex hash.
 * @param fetchImpl - `fetch`, injectable so the tests can mock it.
 * @returns `found` with the network that answered, `not_found` when neither
 * knows the hash, or `indeterminate` when a network could not be asked — which
 * is not the same answer and is never reported as one.
 */
export async function lookupTransaction(hash: string, fetchImpl: FetchLike): Promise<LookupResult> {
  const errors: string[] = [];
  for (const network of ["testnet", "mainnet"] as const) {
    const result = await get(`${HORIZON_ORIGINS[network]}/transactions/${hash}`, fetchImpl);
    if (result.kind === "not_found") {
      continue;
    }
    if (result.kind === "error") {
      errors.push(`${network}: ${result.reason}`);
      continue;
    }
    const record = parseRecord(result.body);
    if (record === null) {
      errors.push(`${network}: the answer was not a transaction record`);
      continue;
    }
    return { kind: "found", network, transaction: record };
  }
  if (errors.length > 0) {
    return { kind: "indeterminate", reason: errors.join("; ") };
  }
  return { kind: "not_found" };
}
