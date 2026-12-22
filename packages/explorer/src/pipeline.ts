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
export type StageStatus = "ok" | "failed" | "pending" | "not_reached";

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
