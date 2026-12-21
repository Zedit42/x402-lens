/**
 * Running a probe set for one attempt.
 *
 * The two account reads run together — a failed payment is the slow path, and
 * the payer and payee are independent — and they run through
 * `Promise.allSettled` so one broken read cannot take the other with it.
 *
 * A rejected read becomes a `null` snapshot plus the raw reason. That shape is
 * deliberate: the diagnosis engine derives no account-level cause from a null
 * snapshot, so a probe that failed can never be reported as a missing trustline
 * or an empty balance. The reason is carried in `simulationError`, which lands
 * in the evidence verbatim.
 */

import type { AccountSnapshot, ProbeResults, RequestedAsset } from "@x402-lens/core";

import type { LedgerReader } from "./reader.js";

/** What to probe for one attempt. */
export interface ProbeInput {
  payer: string | null;
  payee: string | null;
  asset: RequestedAsset;
  network: string;
}

/** The outcome of one probe run: what was observed, and what could not be. */
export interface ProbeRun {
  results: ProbeResults;
  /** Raw reasons for reads that were indeterminate. Empty when all succeeded. */
  indeterminate: string[];
}

/**
 * Reads payer and payee for one asset, in parallel, tolerating either failing.
 *
 * @returns Snapshot results, with `null` in place of any read that could not be
 * trusted, and the raw failure reasons beside them.
 */
export async function runProbes(reader: LedgerReader, input: ProbeInput): Promise<ProbeRun> {
  const targets: Array<{ role: "payer" | "payee"; account: string }> = [];
  if (input.payer !== null) {
    targets.push({ role: "payer", account: input.payer });
  }
  if (input.payee !== null && input.payee !== input.payer) {
    targets.push({ role: "payee", account: input.payee });
  }

  const settled = await Promise.allSettled(
    targets.map((target) =>
      reader.readAccount({ account: target.account, asset: input.asset, network: input.network }),
    ),
  );

  const byRole: Record<"payer" | "payee", AccountSnapshot | null> = { payer: null, payee: null };
  const indeterminate: string[] = [];

  settled.forEach((outcome, index) => {
    const target = targets[index];
    if (target === undefined) {
      return;
    }
    if (outcome.status === "fulfilled") {
      byRole[target.role] = outcome.value;
      return;
    }
    indeterminate.push(`${target.role} ${target.account}: ${reasonOf(outcome.reason)}`);
  });

  return {
    results: {
      payer: byRole.payer,
      payee: byRole.payee,
      transaction: null,
      simulationError: indeterminate.length > 0 ? indeterminate.join("; ") : null,
      probesRunAt: new Date().toISOString(),
    },
    indeterminate,
  };
}

/** A raw reason for a rejection, never interpreted. */
function reasonOf(reason: unknown): string {
  if (reason instanceof Error) {
    return reason.message;
  }
  return String(reason);
}
