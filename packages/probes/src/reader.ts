/**
 * The ledger reader: two reads per account, one for existence, one for the asset.
 *
 * Why these two reads, and not Horizon:
 *
 *  - `getLedgerEntries` on the account's ledger key answers "does this account
 *    exist" and gives the native balance. A missing account is an empty
 *    `entries` array, which is a fact, not an error.
 *  - Trustline and asset balance are read from the SEP-41 contract, not from a
 *    classic trustline record, because that is what the payment moves:
 *    `@x402/stellar` 2.34.0 treats `requirements.asset` as a contract address
 *    (`STELLAR_ASSET_ADDRESS_REGEX = /^C…/`) and builds a `transfer` call on it
 *    (`exact/client/index.js:290`, `exact/facilitator/index.js:483-489`). A
 *    classic trustline read would answer a different question than the one the
 *    facilitator asks.
 *  - The contract's own error text is what the official client matches against,
 *    so a success/failure of `balance(account)` is the same evidence the client
 *    uses (`dist/cjs/index.js:166-213`). One call gives trustline presence and
 *    the balance together.
 *
 * Read-only by construction: the transaction handed to `simulateTransaction` is
 * unsigned (`signatures.length === 0`), and nothing in this file can sign or
 * submit it.
 */

import {
  Account,
  Address,
  Keypair,
  Operation,
  TransactionBuilder,
  scValToBigInt,
  xdr,
} from "@stellar/stellar-sdk";
import type { AccountSnapshot, RequestedAsset, TransactionSnapshot } from "@x402-lens/core";

import { ProbeIndeterminateError } from "./errors.js";
import { INSUFFICIENT_BALANCE_MESSAGE, TRUSTLINE_MISSING_MESSAGE } from "./messages.js";
import { postReadOnly, type RpcOptions } from "./rpc.js";

/** Network passphrase and RPC endpoint per CAIP-2 id, as the SDK defines them. */
const NETWORKS: Record<string, { passphrase: string; rpc: string }> = {
  "stellar:testnet": {
    // @x402/stellar 2.34.0 dist/cjs/index.js:79 and exact/client/index.js:33
    passphrase: "Test SDF Network ; September 2015",
    rpc: "https://soroban-testnet.stellar.org",
  },
  "stellar:pubnet": {
    // @x402/stellar 2.34.0 dist/cjs/index.js:78
    passphrase: "Public Global Stellar Network ; September 2015",
    rpc: "https://soroban-mainnet.stellar.org",
  },
};

/** Options shared by every reader. */
export interface ReaderOptions extends RpcOptions {
  /** Cache lifetime in milliseconds. Default 5000. */
  cacheTtlMs?: number;
  /** Injectable clock, so cache expiry is testable. Default `Date.now`. */
  now?: () => number;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const DEFAULT_CACHE_TTL_MS = 5000;

/** A raw value from a reply, as text, without guessing at its type. */
function rawValue(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (value instanceof Error) {
    return value.message;
  }
  try {
    return JSON.stringify(value) ?? "null";
  } catch {
    return "unreadable value";
  }
}

/**
 * Turns one diagnostic event's data field into its string arguments.
 *
 * `@x402/stellar` calls `humanizeEvents` and inspects `event.data[0]`
 * (`dist/cjs/index.js:173-180`). We do the same comparison on the raw base64
 * event, so a message the client would match is a message we match.
 */
function diagnosticStrings(events: unknown): string[] {
  if (!Array.isArray(events)) {
    return [];
  }
  const found: string[] = [];
  for (const raw of events) {
    if (typeof raw !== "string") {
      continue;
    }
    try {
      // @stellar/stellar-sdk 17.5.0 exposes these XDR wrappers as plain fields
      // discriminated by `type`, not as `switch()` accessors.
      const parsed = xdr.DiagnosticEvent.fromXDR(raw, "base64");
      const data: unknown = parsed.event.body.v0.data;
      if (
        typeof data !== "object" ||
        data === null ||
        (data as { type?: string }).type !== "scvVec"
      ) {
        continue;
      }
      for (const item of (data as { vec?: unknown[] }).vec ?? []) {
        // An ScVal string arrives as `{ type: "scvString", str: XdrString }` in
        // 17.5.0's XDR wrappers. The field is `str`, and it is a wrapper whose
        // `toString()` is the text — the same thing the SDK's humanizeEvents
        // hands to `getDiagnosticErrorArgs`.
        const entry = item as { type?: string; str?: unknown };
        if (entry.type !== "scvString" || !(entry.str instanceof xdr.XdrString)) {
          continue;
        }
        // `XdrString.toString()` is the text itself; `String(x)` on the wrapper
        // would be the same call, spelled so a reader can see it is intended.
        found.push(entry.str.toString());
      }
    } catch {
      // A single unreadable event is not a reason to discard the others.
      continue;
    }
  }
  return found;
}

/**
 * Builds the unsigned `balance(account)` transaction for the asset contract.
 *
 * Unsigned on purpose: `signatures` stays empty and no signer is ever created.
 */
function balanceCall(account: string, asset: string, passphrase: string) {
  const source = new Account(account, "1");
  return new TransactionBuilder(source, { fee: "100000", networkPassphrase: passphrase })
    .addOperation(
      Operation.invokeContractFunction({
        contract: asset,
        function: "balance",
        args: [Address.fromString(account).toScVal()],
      }),
    )
    .setTimeout(30)
    .build();
}

/** The `i128` amount a successful simulation returned, as an integer string. */
function simulatedBalanceXdr(result: unknown): string | null {
  if (typeof result !== "object" || result === null) {
    return null;
  }
  const results = (result as { results?: Array<{ xdr?: unknown }> }).results;
  const first = results?.[0]?.xdr;
  if (typeof first !== "string") {
    return null;
  }
  try {
    // scValToBigInt handles the 64-bit hi/lo split of an i128 for us; the raw
    // ScVal wrapper exposes `i128` as `{ hi, lo }`, not as a callable method.
    return scValToBigInt(xdr.ScVal.fromXDR(first, "base64")).toString();
  } catch {
    return null;
  }
}

/** The native balance of an account ledger entry, as an integer string. */
function nativeBalanceXdr(entryXdr: string): string | null {
  try {
    const data = xdr.LedgerEntryData.fromXDR(entryXdr, "base64");
    if (data.type !== "account") {
      return null;
    }
    const balance: unknown = data.account.balance;
    return typeof balance === "bigint" ? balance.toString() : null;
  } catch {
    return null;
  }
}

/**
 * A read-only account reader with a small TTL cache.
 *
 * Every failure mode raises {@link ProbeIndeterminateError}: a timeout, an HTTP
 * error, an unparseable diagnostic message. No partial snapshot is ever
 * returned, so a caller cannot mistake a failed probe for an observation.
 */
export class LedgerReader {
  private readonly options: ReaderOptions;
  private readonly cache = new Map<string, CacheEntry<AccountSnapshot>>();
  private readonly now: () => number;

  constructor(options: ReaderOptions) {
    this.options = options;
    this.now = options.now ?? (() => Date.now());
  }

  private endpoint(network: string): { passphrase: string; rpc: string; url: string } {
    const known = NETWORKS[network];
    if (known === undefined) {
      throw new ProbeIndeterminateError(`no RPC endpoint known for network ${network}`);
    }
    return { ...known, url: this.options.url === "" ? known.rpc : this.options.url };
  }

  /**
   * Reads one account's existence, native balance, trustline and asset balance.
   *
   * @returns A snapshot with every field either observed or explicitly null.
   * @throws ProbeIndeterminateError when either read could not be trusted.
   */
  async readAccount(input: {
    account: string;
    asset: RequestedAsset;
    network: string;
  }): Promise<AccountSnapshot> {
    const key = `${input.account}|${input.asset.issuer}|${input.network}`;
    const hit = this.cache.get(key);
    if (hit !== undefined && hit.expiresAt > this.now()) {
      return hit.value;
    }

    const endpoint = this.endpoint(input.network);
    let accountKey: string;
    try {
      accountKey = xdr.LedgerKey.account(
        new xdr.LedgerKeyAccount({
          accountId: Keypair.fromPublicKey(input.account).xdrAccountId(),
        }),
      ).toXDR("base64");
    } catch {
      throw new ProbeIndeterminateError(`not a Stellar account address: ${input.account}`);
    }

    const existence = await postReadOnly(
      "getLedgerEntries",
      { keys: [accountKey] },
      {
        ...this.options,
        url: endpoint.url,
      },
    );
    if (!existence.ok) {
      throw new ProbeIndeterminateError(existence.failure.reason);
    }
    const entries = (existence.result as { entries?: unknown[] }).entries ?? [];
    if (entries.length === 0) {
      const missing: AccountSnapshot = {
        exists: false,
        nativeBalance: null,
        trustlineExists: null,
        trustlineLimit: null,
        assetBalance: null,
      };
      this.put(key, missing);
      return missing;
    }
    const entryXdr = (entries[0] as { xdr?: unknown }).xdr;
    if (typeof entryXdr !== "string") {
      throw new ProbeIndeterminateError("getLedgerEntries returned an entry without xdr");
    }
    const nativeBalance = nativeBalanceXdr(entryXdr);
    if (nativeBalance === null) {
      throw new ProbeIndeterminateError("account ledger entry could not be decoded");
    }

    const transaction = balanceCall(input.account, input.asset.issuer, endpoint.passphrase);
    const simulation = await postReadOnly(
      "simulateTransaction",
      { transaction: transaction.toXDR(), resourceConfig: { instructionLeeway: 300000 } },
      { ...this.options, url: endpoint.url },
    );
    if (!simulation.ok) {
      throw new ProbeIndeterminateError(simulation.failure.reason);
    }

    const result = simulation.result as { error?: unknown; events?: unknown; results?: unknown };
    if (result.error !== undefined) {
      const strings = diagnosticStrings(result.events);
      const saysTrustline = strings.some((s) => s.includes(TRUSTLINE_MISSING_MESSAGE));
      const saysBalance = strings.some((s) => s.includes(INSUFFICIENT_BALANCE_MESSAGE));
      if (saysTrustline) {
        const absent: AccountSnapshot = {
          exists: true,
          nativeBalance,
          trustlineExists: false,
          trustlineLimit: null,
          assetBalance: null,
        };
        this.put(key, absent);
        return absent;
      }
      if (saysBalance) {
        // The contract refused a balance read for a limit reason: a trustline
        // exists, but the amount is not usable. Not an account-level fact we
        // can state as a number, so the balance stays null.
        const unusable: AccountSnapshot = {
          exists: true,
          nativeBalance,
          trustlineExists: true,
          trustlineLimit: null,
          assetBalance: null,
        };
        this.put(key, unusable);
        return unusable;
      }
      throw new ProbeIndeterminateError(
        `balance simulation failed without a recognised diagnostic: ${rawValue(result.error)}`,
      );
    }

    const assetBalance = simulatedBalanceXdr(result);
    if (assetBalance === null) {
      throw new ProbeIndeterminateError("balance simulation succeeded without an i128 result");
    }
    const present: AccountSnapshot = {
      exists: true,
      nativeBalance,
      trustlineExists: true,
      trustlineLimit: null,
      assetBalance,
    };
    this.put(key, present);
    return present;
  }

  /**
   * Reads the ledger's view of a transaction hash.
   *
   * @throws ProbeIndeterminateError when the read itself failed.
   */
  async readTransaction(input: { hash: string; network: string }): Promise<TransactionSnapshot> {
    const endpoint = this.endpoint(input.network);
    const response = await postReadOnly(
      "getTransaction",
      { hash: input.hash },
      { ...this.options, url: endpoint.url },
    );
    if (!response.ok) {
      throw new ProbeIndeterminateError(response.failure.reason);
    }
    const result = response.result as { status?: unknown; ledger?: unknown };
    const status = typeof result.status === "string" ? result.status : "";
    const ledger = typeof result.ledger === "number" ? result.ledger : null;
    if (status === "SUCCESS") {
      return { outcome: "success", ledger };
    }
    if (status === "FAILED") {
      return { outcome: "failed", ledger };
    }
    if (status === "NOT_FOUND") {
      return { outcome: "not_found", ledger: null };
    }
    return { outcome: "unknown", ledger: null };
  }

  private put(key: string, value: AccountSnapshot): void {
    const ttl = this.options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    this.cache.set(key, { value, expiresAt: this.now() + ttl });
  }
}
