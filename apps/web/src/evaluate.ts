/**
 * Turning one transaction into the page's view of it.
 *
 * The chain of reasoning is short and each step is allowed to say "I do not
 * know":
 *
 *  1. ask Horizon (testnet, then mainnet); a miss is "not found", an unanswered
 *     request is "indeterminate", and neither is ever reported as a failure;
 *  2. decode the envelope and apply the four-condition x402 shape rule (see
 *     `X402Shape` in xdr.ts): a transaction whose call is not SEP-41
 *     `transfer(from, to, amount)`, or whose payer sourced the transaction
 *     itself, or whose authorization entry does not name the payer, or whose
 *     root invocation has sub-invocations, gets its facts shown and NO
 *     diagnosis;
 *  3. if the user pasted a PAYMENT-RESPONSE value, hand the receipt and the
 *     ledger result to `@x402-lens/core`'s diagnose() and show what it says —
 *     including the case this tool exists for, where the facilitator reported a
 *     failure for a transaction the ledger settled;
 *  4. without a receipt there is nothing to compare, so the only diagnosis shown
 *     is the ledger's own: the confirmation stage, with every off-chain stage
 *     marked unobservable.
 *
 * The contradiction verdict is not reimplemented here: `diagnose()` sets
 * `evidence.facilitatorContradictedLedger`, and the page reads that field.
 */

import {
  diagnose,
  readPaymentResponseHeader,
  type Diagnosis,
  type FacilitatorReplyInput,
  type SettlementResolution,
} from "@x402-lens/core";

import { classifyHeaderInput, type HeaderInput } from "./input.js";
import { lookupTransaction, type FetchLike, type HorizonNetwork } from "./horizon.js";
import { decodeEnvelope, type DecodedTransaction, type X402Shape } from "./xdr.js";

/** The header names a user might paste along with the value. */
const HEADER_LINE = /^(PAYMENT-RESPONSE|X-PAYMENT-RESPONSE)\s*:\s*(.*)$/i;

/** A receipt the page read from the pasted header. */
export interface HeaderView {
  /** Which header name the value arrived under, when the caller said. */
  name: string | null;
  /** Whether the header was present at all. */
  present: boolean;
  /** The receipt's own verdict, when it could be decoded. */
  success: boolean | null;
  /** The receipt's transaction hash, when it carried one. */
  transaction: string | null;
  /** The receipt's failure code, when it carried one. */
  errorReason: string | null;
  /** Why the value could not be read, when it could not. */
  problem: string | null;
}

/** What the page shows for a transaction it could read. */
export interface TransactionView {
  hash: string;
  network: HorizonNetwork;
  ledger: number;
  createdAt: string;
  successful: boolean;
  feeBump: boolean;
  feeAccount: string;
  sourceAccount: string;
  transfer: DecodedTransaction["transfer"];
  notTransferReason: string | null;
  /** The four-condition x402 shape verdict over the transfer and its entries. */
  shape: X402Shape;
  header: HeaderView | null;
  /**
   * The receipt's own transaction hash when it names a transaction other than
   * the one this page looked up.
   *
   * A receipt for another transaction says nothing about this one, so it is not
   * compared: no diagnosis is given the receipt, no banner is shown, and the
   * page says so in a sentence of its own. `header` is null in that case.
   */
  headerMismatch: string | null;
  /**
   * True when a receipt was supplied but it names no transaction at all.
   *
   * A receipt with no `transaction` field answers for nothing in particular, so
   * it is shown as the user's receipt and never compared: no banner, no cause,
   * no diagnosis is built from it. The page says so in one sentence.
   */
  headerUnnamed: boolean;
  /**
   * True when the page was opened with `?example=header` at a hash that has no
   * example receipt.
   *
   * The arranged receipt belongs to one transaction. On any other hash the
   * parameter is dropped and the receipt block is not drawn at all: there is no
   * receipt to talk about, and a section saying "no receipt was supplied" would
   * invite the reader to think one was expected.
   */
  exampleParameterIgnored: boolean;
  /**
   * Whether the header came from the example button rather than a paste.
   *
   * True only for `?example=header`, where the receipt is one this repository
   * constructed. The page says "arranged" for that case and for nothing else: a
   * pasted value carries no provenance, and the page does not guess at one.
   */
  headerArranged: boolean;
  diagnosis: Diagnosis | null;
  /** Set when the receipt and the ledger disagree, in either direction. */
  contradiction: "facilitator_failed_ledger_success" | "facilitator_success_ledger_failed" | null;
}

/** Everything the page can end up showing. */
export type View =
  | { kind: "not_found"; hash: string }
  | { kind: "indeterminate"; hash: string; reason: string }
  | { kind: "seed_refused" }
  | { kind: "tx"; transaction: TransactionView };

/**
 * Splits a pasted header line into its name and value, when it is one.
 *
 * A bare base64 value has no colon in it, so a value that does is treated as a
 * `Name: value` line and the name is kept for display.
 */
function splitHeaderLine(raw: string): { name: string | null; value: string } {
  const match = HEADER_LINE.exec(raw.trim());
  if (match === null) {
    return { name: null, value: raw.trim() };
  }
  return { name: (match[1] ?? "").toUpperCase(), value: (match[2] ?? "").trim() };
}

/** Builds the header view from a pasted value. */
function readHeader(raw: string): HeaderView {
  const { name: lineName, value } = splitHeaderLine(raw);
  const reading = readPaymentResponseHeader({ "PAYMENT-RESPONSE": value });
  return {
    name: lineName ?? reading.name,
    present: reading.present,
    success: reading.receipt?.success ?? null,
    transaction: reading.receipt?.transaction ?? null,
    errorReason: reading.receipt?.errorReason ?? null,
    problem: reading.problem,
  };
}

/** The CAIP-2 id for a Horizon network. */
function caip2(network: HorizonNetwork): string {
  return network === "testnet" ? "stellar:testnet" : "stellar:pubnet";
}

/**
 * Diagnoses a transaction the page has read.
 *
 * The ledger is the authority on the settlement, so the resolution is always
 * supplied and always resolved: the transaction record we are looking at IS the
 * ledger's answer for that hash. What the receipt adds is the facilitator's
 * claim, and diagnose() is what compares the two.
 */
async function diagnoseTransaction(
  tx: {
    hash: string;
    network: HorizonNetwork;
    successful: boolean;
    createdAt: string;
    feeBump: boolean;
    feeAccount: string;
    sourceAccount: string;
  },
  decoded: DecodedTransaction,
  header: HeaderView | null,
): Promise<Diagnosis> {
  const transfer = decoded.transfer;
  const resolution: SettlementResolution = {
    hash: tx.hash,
    resolved: true,
    resolvedBy: "ledger",
    ledgerOutcome: tx.successful ? "success" : "failed",
  };
  const reply: FacilitatorReplyInput | null =
    header === null
      ? null
      : {
          kind: "settle_response",
          success: header.success,
          invalidReason: null,
          errorReason: header.errorReason,
          errorMessage: header.problem,
          transaction: header.transaction,
          payer: decoded.transfer?.from ?? null,
          network: caip2(tx.network),
          extra: null,
          httpStatus: null,
        };
  return diagnose({
    // One transaction is one attempt: the id the page shows is keyed by the
    // hash the ledger answered for, which is unique per attempt by definition.
    traceId: `x402:tx:${tx.hash.slice(0, 32)}`,
    stageReached: "confirm",
    requirements:
      transfer === null
        ? null
        : {
            amount: transfer.amount,
            assetCode: null,
            asset: transfer.contract,
            payTo: transfer.to,
            network: caip2(tx.network),
            payer: transfer.from,
          },
    http:
      header === null
        ? null
        : {
            paymentRequired: true,
            paymentResponseHeaderPresent: header.present,
            paymentResponseHeaderName: header.name,
            status: null,
          },
    clientException: null,
    facilitator: reply,
    probes: null,
    facilitatorTransportError: null,
    settlementWindow: null,
    capturedAt: tx.createdAt === "" ? new Date().toISOString() : tx.createdAt,
    resolution,
  });
}

/** The pasted-header box, already classified. */
export interface EvaluateInput {
  /** The transaction hash, already validated as 64 hex characters. */
  hash: string;
  /** The raw header box, empty when the user left it alone. */
  header: string;
  /** True when the header is the constructed example, not a user's paste. */
  headerArranged?: boolean;
  /** True when `?example=header` was asked for at a hash it does not belong to. */
  exampleParameterIgnored?: boolean;
  /** `fetch`, injected so tests can answer it. */
  fetchImpl: FetchLike;
}

/** Decides the contradiction flag from a diagnosis and the header it was built with. */
function contradictionOf(
  diagnosis: Diagnosis,
  header: HeaderView | null,
  successful: boolean,
): TransactionView["contradiction"] {
  if (header === null) {
    return null;
  }
  if (diagnosis.evidence.facilitatorContradictedLedger) {
    return "facilitator_failed_ledger_success";
  }
  if (header.success === true && !successful) {
    return "facilitator_success_ledger_failed";
  }
  return null;
}

/**
 * Runs the whole pipeline for one input: lookup, decode, (optionally) diagnose.
 *
 * @param input - The hash, the header box and the fetch implementation.
 * @returns What the page should show, as data the renderer turns into markup.
 */
export async function evaluate(input: EvaluateInput): Promise<View> {
  // `?example=header` is dropped before anything else when it lands on a hash
  // the arranged receipt does not belong to: there is no receipt to show, and
  // no section saying one is missing.
  const headerText = input.exampleParameterIgnored === true ? "" : input.header;
  const classified: HeaderInput = classifyHeaderInput(headerText);
  if (classified.kind === "seed") {
    return { kind: "seed_refused" };
  }
  const lookup = await lookupTransaction(input.hash, input.fetchImpl);
  if (lookup.kind === "not_found") {
    return { kind: "not_found", hash: input.hash };
  }
  if (lookup.kind === "indeterminate") {
    return { kind: "indeterminate", hash: input.hash, reason: lookup.reason };
  }
  const record = lookup.transaction;
  const decoded = decodeEnvelope(record.envelopeXdr);
  const read = classified.kind === "value" ? readHeader(classified.value) : null;
  // A receipt that names a different transaction is not this transaction's
  // receipt: it is dropped before any comparison, and the page says why.
  const mismatch =
    read !== null &&
    read.transaction !== null &&
    read.transaction.trim().toLowerCase() !== record.hash.toLowerCase();
  const header = mismatch ? null : read;
  const headerMismatch = mismatch && read !== null ? read.transaction : null;
  // A receipt that names no transaction answers for nothing in particular: it
  // is shown, and it is not compared.
  const headerUnnamed =
    read !== null && (read.transaction === null || read.transaction.trim() === "");
  const compared = header !== null && !headerUnnamed ? header : null;

  if (decoded === null) {
    return {
      kind: "tx",
      transaction: {
        hash: record.hash,
        network: lookup.network,
        ledger: record.ledger,
        createdAt: record.createdAt,
        successful: record.successful,
        feeBump: false,
        feeAccount: record.feeAccount === "" ? record.sourceAccount : record.feeAccount,
        sourceAccount: record.sourceAccount,
        transfer: null,
        notTransferReason: "the transaction envelope could not be read",
        shape: { shaped: false, reason: "the envelope could not be read" },
        header,
        headerMismatch,
        headerUnnamed,
        exampleParameterIgnored: input.exampleParameterIgnored === true,
        headerArranged: header !== null && input.headerArranged === true,
        diagnosis: null,
        contradiction: null,
      },
    };
  }

  const diagnosis = !decoded.shape.shaped
    ? null
    : await diagnoseTransaction(
        {
          hash: record.hash,
          network: lookup.network,
          successful: record.successful,
          createdAt: record.createdAt,
          feeBump: decoded.feeBump,
          feeAccount: decoded.feeAccount,
          sourceAccount: decoded.sourceAccount,
        },
        decoded,
        compared,
      );

  return {
    kind: "tx",
    transaction: {
      hash: record.hash,
      network: lookup.network,
      ledger: record.ledger,
      createdAt: record.createdAt,
      successful: record.successful,
      feeBump: decoded.feeBump,
      feeAccount: decoded.feeAccount,
      sourceAccount: decoded.sourceAccount,
      transfer: decoded.transfer,
      notTransferReason: decoded.notTransferReason,
      shape: decoded.shape,
      header,
      headerMismatch,
      headerUnnamed,
      exampleParameterIgnored: input.exampleParameterIgnored === true,
      headerArranged: header !== null && input.headerArranged === true,
      diagnosis,
      contradiction:
        diagnosis === null ? null : contradictionOf(diagnosis, compared, record.successful),
    },
  };
}
