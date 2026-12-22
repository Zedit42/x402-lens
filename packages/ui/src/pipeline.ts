/**
 * The six stages, as a pipeline over one diagnosis.
 *
 * The stage names are BUILD_SPEC.md 5's list, taken from `@x402-lens/core`'s
 * `STAGES` constant rather than retyped here, so the UI cannot drift from the
 * contract. A diagnosis records the stage a payment REACHED plus its outcome,
 * which is enough to say, for each stage in the spec's order, whether it is ok,
 * failed, pending or not reached.
 */

import { STAGES } from "@x402-lens/core";
import type { Diagnosis, Outcome, Stage } from "@x402-lens/core";

/** What a single stage of the pipeline shows. */
export type StageStatus = "ok" | "failed" | "pending" | "not_reached" | "not_observable";

/** One stage, with the status the diagnosis implies. */
export interface StageView {
  /** Spec stage name, e.g. `verify`. */
  stage: Stage;
  /** Position in the pipeline, 1-based. */
  position: number;
  /** Status as the UI shows it. */
  status: StageStatus;
  /** Whether this stage actually failed: the payment reached it and its outcome is `failed`. */
  isFailingStage: boolean;
  /**
   * Whether the payment stopped here for some reason other than success.
   *
   * True for a failed stage and for a pending one, false for a stage that came
   * back `ok`. A payment that went through has no stage to warn about, so a
   * settled diagnosis has no stopped stage at all.
   */
  isStoppedStage: boolean;
}

/** Maps a diagnosis outcome onto the status the stage it reached carries. */
function statusFor(outcome: Outcome): StageStatus {
  switch (outcome) {
    case "ok":
      return "ok";
    case "failed":
      return "failed";
    case "settlement_pending":
      return "pending";
  }
}

/**
 * Builds the six-stage pipeline for one diagnosis.
 *
 * Stages before the one reached are `ok` — the payment got past them — the
 * stage reached carries the outcome, and everything after it is `not_reached`.
 * `settlement_pending` becomes `pending`, never `failed`: the ledger has not
 * settled, so calling that stage failed would be a false report about a payment
 * that may already have moved money (BUILD_SPEC.md:179).
 */
export function pipelineFor(diagnosis: Diagnosis): StageView[] {
  const reachedIndex = STAGES.indexOf(diagnosis.stage);
  return STAGES.map((stage, index) => {
    const status: StageStatus =
      index < reachedIndex
        ? "ok"
        : index > reachedIndex
          ? "not_reached"
          : statusFor(diagnosis.outcome);
    const reached = index === reachedIndex;
    return {
      stage,
      position: index + 1,
      status,
      isFailingStage: reached && status === "failed",
      isStoppedStage: reached && status !== "ok",
    };
  });
}

/** The status shown for each stage, keyed by stage name. */
export function stageStatuses(diagnosis: Diagnosis): Record<Stage, StageStatus> {
  const out = {} as Record<Stage, StageStatus>;
  for (const view of pipelineFor(diagnosis)) {
    out[view.stage] = view.status;
  }
  return out;
}

/**
 * How a stage status is written out.
 *
 * `not_observable` has a sentence rather than a word: a stage the ledger cannot
 * speak to is not "unknown" and not "not reached" — the payment may well have
 * passed through it, we simply cannot see it from here, and the label has to say
 * so rather than leave a reader to guess.
 */
export function stageStatusLabel(status: StageStatus): string {
  switch (status) {
    case "ok":
      return "ok";
    case "failed":
      return "failed";
    case "pending":
      return "pending";
    case "not_reached":
      return "not reached";
    case "not_observable":
      return "not observable from the ledger";
  }
}

/**
 * The stages a ledger read can speak to.
 *
 * The public web explorer has no access to the client, the facilitator or the
 * resource server: all it can see is what the chain recorded. A settled Soroban
 * call is the on-chain confirmation, which is the `confirm` stage; everything
 * else happened off-chain and is marked `not_observable` rather than filled in.
 */
export const LEDGER_OBSERVABLE_STAGES: readonly Stage[] = ["confirm"];

/**
 * Builds the pipeline for a view that only has the ledger.
 *
 * Same six stages, same order, same names — but a stage the ledger cannot
 * speak to is `not_observable`, never `ok` and never `failed`. Filling those in
 * from the final outcome would be a report about steps nobody observed.
 */
export function ledgerPipelineFor(diagnosis: Diagnosis): StageView[] {
  return pipelineFor(diagnosis).map((view) =>
    LEDGER_OBSERVABLE_STAGES.includes(view.stage)
      ? view
      : { ...view, status: "not_observable", isFailingStage: false, isStoppedStage: false },
  );
}
