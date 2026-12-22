/**
 * A minimal, read-only XDR reader for Stellar transaction envelopes.
 *
 * The web explorer runs in a browser with no backend. The Stellar SDK is far
 * too large to ship and is a signing library this repository refuses to bundle
 * at all, so what is here is the narrowest possible XDR walk: enough to find
 * the one thing the page shows — an `invokeHostFunction` operation calling
 * SEP-41 `transfer(from, to, amount)` on a token contract — and the accounts
 * and fee payer around it.
 *
 * Everything here is a pure function over a base64 string. It decodes; it never
 * encodes, signs or submits. An envelope it does not understand returns null
 * rather than a guess: the page then says the transaction does not look like an
 * x402 payment instead of inventing a diagnosis.
 *
 * The wire format is Stellar's XDR (RFC 4506): big-endian, 4-byte aligned, the
 * arm index of a union first. Only the arms a Soroban token transfer can carry
 * are interpreted; anything else is either skipped by its declared length or
 * makes the decode fail closed.
 */

import { encodeAccountStrkey, encodeContractStrkey } from "@x402-lens/core";

/** A byte cursor over a decoded XDR buffer. */
class Cursor {
  private offset = 0;

  constructor(private readonly bytes: Uint8Array) {}

  /** Reads `n` raw bytes without alignment. */
  take(n: number): Uint8Array {
    if (this.offset + n > this.bytes.length) {
      throw new Error("XDR ended early");
    }
    const out = this.bytes.subarray(this.offset, this.offset + n);
    this.offset += n;
    return out;
  }

  /** Reads an unsigned 32-bit integer, big-endian. */
  u32(): number {
    const b = this.take(4);
    return ((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0;
  }

  /** Reads a signed 64-bit integer as a decimal string. */
  i64(): string {
    const b = this.take(8);
    let value = 0n;
    for (const byte of b) {
      value = (value << 8n) | BigInt(byte);
    }
    return BigInt.asIntN(64, value).toString();
  }

  /** Reads a length-prefixed opaque blob and its four-byte padding. */
  opaque(): Uint8Array {
    const length = this.u32();
    if (length > 1_000_000) {
      throw new Error("XDR blob too long");
    }
    const bytes = this.take(length);
    const pad = (4 - (length % 4)) % 4;
    if (pad > 0) {
      this.take(pad);
    }
    return bytes;
  }

  /** Reads a length-prefixed UTF-8 string. */
  string(): string {
    return new TextDecoder().decode(this.opaque());
  }
}

/** One account or contract address, as the page shows it. */
export interface DecodedAddress {
  /** `G…` for an account, `C…` for a contract. */
  address: string;
  /** Which kind of address it is. */
  kind: "account" | "contract";
}

/**
 * Reads an `SCAddress`.
 *
 * The arm decides the encoding: `SC_ADDRESS_TYPE_ACCOUNT` (0) is a 32-byte
 * ed25519 key that becomes a `G…` strkey, `SC_ADDRESS_TYPE_CONTRACT` (1) is a
 * 32-byte contract id that becomes a `C…` strkey. Rendering the raw bytes as
 * base64 would name a different address, which is why the conversion is not
 * optional.
 */
function readScAddress(c: Cursor): DecodedAddress {
  const arm = c.u32();
  if (arm === 0) {
    // An account arm carries a `PublicKey`, which is itself a union whose only
    // arm (0) is the 32-byte ed25519 key.
    const keyArm = c.u32();
    if (keyArm !== 0) {
      throw new Error(`unsupported PublicKey arm ${String(keyArm)}`);
    }
    return { address: encodeAccountStrkey(c.take(32)), kind: "account" };
  }
  if (arm === 1) {
    return { address: encodeContractStrkey(c.take(32)), kind: "contract" };
  }
  throw new Error(`unsupported SCAddress arm ${String(arm)}`);
}

/** An `ScVal` arm, as far as a token transfer needs to read it. */
type ScVal =
  | { type: "address"; value: DecodedAddress }
  | { type: "sym"; value: string }
  | { type: "str"; value: string }
  | { type: "i128"; value: string }
  | { type: "u32"; value: number }
  | { type: "other" };

/** `SCValType` arms. */
const SCV_U32 = 3;
const SCV_I32 = 4;
const SCV_U64 = 5;
const SCV_I64 = 6;
const SCV_TIMEPOINT = 7;
const SCV_DURATION = 8;
const SCV_U128 = 9;
const SCV_I128 = 10;
const SCV_U256 = 11;
const SCV_I256 = 12;
const SCV_BYTES = 13;
const SCV_STRING = 14;
const SCV_SYMBOL = 15;
const SCV_ADDRESS = 18;

/** Hex of a byte array, lowercase. */
function hexOf(bytes: Uint8Array): string {
  let out = "";
  for (const b of bytes) {
    out += b.toString(16).padStart(2, "0");
  }
  return out;
}

/** Reads a 128-bit two's-complement integer as a decimal string. */
function readI128(c: Cursor): string {
  const hi = BigInt.asIntN(64, BigInt(`0x${hexOf(c.take(8))}`));
  const lo = BigInt(`0x${hexOf(c.take(8))}`);
  return ((hi << 64n) | lo).toString();
}

/** Reads one `ScVal`, consuming exactly its bytes whatever the arm. */
function readScVal(c: Cursor): ScVal {
  const arm = c.u32();
  switch (arm) {
    case 0: // bool
    case SCV_I32:
      c.take(4);
      return { type: "other" };
    case 1: // void
      return { type: "other" };
    case SCV_U32:
      return { type: "u32", value: c.u32() };
    case SCV_U64:
      c.take(8);
      return { type: "other" };
    case SCV_I64:
    case SCV_TIMEPOINT:
    case SCV_DURATION:
      c.take(8);
      return { type: "other" };
    case SCV_U128:
      c.take(16);
      return { type: "other" };
    case SCV_I128:
      return { type: "i128", value: readI128(c) };
    case SCV_U256:
    case SCV_I256:
      c.take(32);
      return { type: "other" };
    case SCV_BYTES:
      c.opaque();
      return { type: "other" };
    case SCV_STRING:
      return { type: "str", value: c.string() };
    case SCV_SYMBOL:
      return { type: "sym", value: c.string() };
    case SCV_ADDRESS:
      return { type: "address", value: readScAddress(c) };
    default:
      throw new Error(`unsupported ScVal arm ${String(arm)}`);
  }
}

/** A SEP-41 transfer as the ledger recorded it. */
export interface DecodedTransfer {
  /** Token contract, `C…`. */
  contract: string;
  /** Sending account, `G…`. */
  from: string;
  /** Receiving account, `G…`. */
  to: string;
  /** Amount in stroops, integer string. Never a number. */
  amount: string;
}

/** What the envelope decode found. */
export interface DecodedTransaction {
  /** Fee source account, `G…`: the fee-bump sponsor when there is one. */
  feeAccount: string;
  /** The transaction's own source account, `G…`. */
  sourceAccount: string;
  /** Whether a fee-bump envelope wrapped the transaction. */
  feeBump: boolean;
  /** How many operations the transaction carries. */
  operationCount: number;
  /** The single SEP-41 transfer, when the transaction is exactly that. */
  transfer: DecodedTransfer | null;
  /** Why there is no readable transfer, when there is not. */
  notTransferReason: string | null;
}

/** `EnvelopeType` arms. */
const ENVELOPE_TX_V0 = 0;
const ENVELOPE_TX = 2;
const ENVELOPE_TX_FEE_BUMP = 5;

/** `OperationType` arm for a Soroban host-function call. */
const OP_INVOKE_HOST_FUNCTION = 24;

/** Reads an `OptionalMuxedAccount`, returning the `G…` address. */
function readMuxedAccount(c: Cursor): string {
  const arm = c.u32();
  if (arm === 0) {
    return encodeAccountStrkey(c.take(32));
  }
  if (arm === 1) {
    const key = encodeAccountStrkey(c.take(32));
    c.take(8);
    return key;
  }
  throw new Error(`unsupported MuxedAccount arm ${String(arm)}`);
}

/** Reads `Preconditions` (a.k.a. `cond`), length-driven and self-delimiting. */
function readPreconditions(c: Cursor): void {
  const arm = c.u32();
  if (arm === 0) {
    return;
  }
  if (arm === 1) {
    // PRECOND_TIME: TimeBounds = two int64s.
    c.take(16);
    return;
  }
  if (arm === 2) {
    // PRECOND_V2: optional time bounds, optional ledger bounds, optional
    // minSeqNum, minSeqAge, minSeqLedgerGap, extra signers.
    const hasTime = c.u32();
    if (hasTime === 1) {
      c.take(16);
    }
    const hasLedger = c.u32();
    if (hasLedger === 1) {
      c.take(8);
    }
    const hasMinSeq = c.u32();
    if (hasMinSeq === 1) {
      c.take(8);
    }
    c.take(8); // minSeqAge
    c.take(4); // minSeqLedgerGap
    const signerCount = c.u32();
    for (let i = 0; i < signerCount; i++) {
      c.take(4);
      c.take(32);
    }
    return;
  }
  throw new Error(`unsupported Preconditions arm ${String(arm)}`);
}

/** Reads `Memo`, whose arm says how many bytes follow. */
function readMemo(c: Cursor): void {
  const arm = c.u32();
  if (arm === 0) {
    return;
  }
  if (arm === 1) {
    c.opaque();
    return;
  }
  if (arm === 2) {
    c.take(8);
    return;
  }
  if (arm === 3 || arm === 4) {
    c.take(32);
    return;
  }
  throw new Error(`unsupported Memo arm ${String(arm)}`);
}

/** What one operation yielded. */
interface DecodedOperation {
  transfer: DecodedTransfer | null;
  reason: string | null;
}

/** Reads `HostFunction`, only the invoke-contract arm. */
function readHostFunction(c: Cursor): DecodedOperation {
  const arm = c.u32();
  if (arm !== 0) {
    return { transfer: null, reason: "the host function is not a contract invocation" };
  }
  const contract = readScAddress(c);
  const functionName = c.string();
  // The decision is made from the name alone, before the arguments are read: an
  // invocation of some other function takes arguments of shapes this reader has
  // no reason to know, and a candidate payment is already ruled out by its name.
  if (contract.kind !== "contract") {
    return { transfer: null, reason: "the invocation target is not a contract" };
  }
  if (functionName !== "transfer") {
    return {
      transfer: null,
      reason: `the contract function is \`${functionName}\`, not \`transfer\``,
    };
  }
  const argCount = c.u32();
  const args: ScVal[] = [];
  for (let i = 0; i < argCount; i++) {
    args.push(readScVal(c));
  }
  if (args.length !== 3) {
    return {
      transfer: null,
      reason: `transfer takes three arguments, this call has ${String(argCount)}`,
    };
  }
  const [from, to, amount] = args;
  if (from?.type !== "address" || to?.type !== "address") {
    return { transfer: null, reason: "the transfer arguments are not addresses" };
  }
  if (amount?.type !== "i128") {
    return { transfer: null, reason: "the transfer amount is not an i128" };
  }
  return {
    transfer: {
      contract: contract.address,
      from: from.value.address,
      to: to.value.address,
      amount: amount.value,
    },
    reason: null,
  };
}

/** Reads one `Operation`, consuming the part of it the page needs. */
function readOperation(c: Cursor): DecodedOperation {
  const hasSource = c.u32();
  if (hasSource === 1) {
    readMuxedAccount(c);
  }
  const type = c.u32();
  if (type !== OP_INVOKE_HOST_FUNCTION) {
    return {
      transfer: null,
      reason: `the operation is of type ${String(type)}, not a contract call`,
    };
  }
  return readHostFunction(c);
}

/** The three accounts around the transfer, and why there is no transfer. */
interface TransactionBody {
  sourceAccount: string;
  operationCount: number;
  transfer: DecodedTransfer | null;
  reason: string | null;
}

/**
 * Reads a `Transaction` up to and including its single operation.
 *
 * Nothing after that operation is walked: not the operation's authorization
 * entries, not the `TransactionExt` with its Soroban data. The page reads
 * nothing from them, and stopping there means a shape this reader does not know
 * — an authorization credential arm, an ext version Stellar adds later — cannot
 * break a decode that has already found what it needs.
 */
function readTransaction(c: Cursor): TransactionBody {
  const sourceAccount = readMuxedAccount(c);
  c.take(4); // fee
  c.take(8); // seqNum
  readPreconditions(c);
  readMemo(c);
  const operationCount = c.u32();
  if (operationCount !== 1) {
    // An x402 exact payment is one contract call. Anything else is reported as
    // not being one, and the operations are not walked: the remaining bytes of
    // an operation this reader does not need cannot break a decode that has
    // already decided the answer.
    return {
      sourceAccount,
      operationCount,
      transfer: null,
      reason: `the transaction carries ${String(operationCount)} operations, an x402 payment carries one`,
    };
  }
  const op = readOperation(c);
  return { sourceAccount, operationCount, transfer: op.transfer, reason: op.reason };
}

/** Reads a `TransactionV0` body, the only difference being a bare 32-byte key. */
function readTransactionV0(c: Cursor): TransactionBody {
  const sourceAccount = encodeAccountStrkey(c.take(32));
  c.take(4); // fee
  c.take(8); // seqNum
  readPreconditions(c);
  readMemo(c);
  const operationCount = c.u32();
  if (operationCount !== 1) {
    // An x402 exact payment is one contract call. Anything else is reported as
    // not being one, and the operations are not walked: the remaining bytes of
    // an operation this reader does not need cannot break a decode that has
    // already decided the answer.
    return {
      sourceAccount,
      operationCount,
      transfer: null,
      reason: `the transaction carries ${String(operationCount)} operations, an x402 payment carries one`,
    };
  }
  const op = readOperation(c);
  return { sourceAccount, operationCount, transfer: op.transfer, reason: op.reason };
}

/** Decodes base64 to bytes. `atob` exists in every target browser and Node 18+. */
function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Decodes a `TransactionEnvelope` and finds the SEP-41 transfer inside it.
 *
 * @param envelopeXdr - base64 envelope, exactly as Horizon returns it.
 * @returns The decoded shape, or null when the envelope cannot be read at all.
 */
export function decodeEnvelope(envelopeXdr: string): DecodedTransaction | null {
  try {
    const c = new Cursor(fromBase64(envelopeXdr));
    const envArm = c.u32();
    if (envArm === ENVELOPE_TX_FEE_BUMP) {
      // FeeBumpTransaction: feeSource, fee (int64), innerTx (an EnvelopeType
      // union carrying the Transaction itself), ext.
      const feeSource = readMuxedAccount(c);
      c.take(8);
      const innerArm = c.u32();
      const body = innerArm === ENVELOPE_TX ? readTransaction(c) : null;
      if (body === null) {
        return null;
      }
      return {
        feeAccount: feeSource,
        sourceAccount: body.sourceAccount,
        feeBump: true,
        operationCount: body.operationCount,
        transfer: body.transfer,
        notTransferReason: body.reason,
      };
    }
    if (envArm === ENVELOPE_TX) {
      const body = readTransaction(c);
      return {
        feeAccount: body.sourceAccount,
        sourceAccount: body.sourceAccount,
        feeBump: false,
        operationCount: body.operationCount,
        transfer: body.transfer,
        notTransferReason: body.reason,
      };
    }
    if (envArm === ENVELOPE_TX_V0) {
      const body = readTransactionV0(c);
      return {
        feeAccount: body.sourceAccount,
        sourceAccount: body.sourceAccount,
        feeBump: false,
        operationCount: body.operationCount,
        transfer: body.transfer,
        notTransferReason: body.reason,
      };
    }
    return null;
  } catch {
    return null;
  }
}
