import { STAGES } from "@x402-lens/core";
import { describe, expect, it } from "vitest";

import { pipelineFor, stageStatuses } from "../src/pipeline.js";
import { makeDiagnosis } from "./helpers/diagnosis.js";

describe("pipelineFor", () => {
  it("renders the six spec stages in the spec's order", () => {
    const stages = pipelineFor(makeDiagnosis()).map((view) => view.stage);
    expect(stages).toEqual(["challenge", "sign", "verify", "settle", "confirm", "deliver"]);
    expect(stages).toEqual([...STAGES]);
    expect(pipelineFor(makeDiagnosis()).map((view) => view.position)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("marks stages before the one reached ok, after it not reached, and the one reached failed", () => {
    const views = pipelineFor(makeDiagnosis({ stage: "verify", outcome: "failed" }));
    expect(views.map((view) => view.status)).toEqual([
      "ok",
      "ok",
      "failed",
      "not_reached",
      "not_reached",
      "not_reached",
    ]);
    expect(views.filter((view) => view.isFailingStage).map((view) => view.stage)).toEqual([
      "verify",
    ]);
  });

  it("shows settlement_pending as pending, never as failed", () => {
    const views = pipelineFor(makeDiagnosis({ stage: "confirm", outcome: "settlement_pending" }));
    const confirm = views.find((view) => view.stage === "confirm");
    expect(confirm?.status).toBe("pending");
    expect(views.some((view) => view.status === "failed")).toBe(false);
  });

  it("marks every stage ok for a settled payment", () => {
    const views = pipelineFor(
      makeDiagnosis({ stage: "deliver", outcome: "ok", cause: null, retryable: false }),
    );
    // A payment that went through has no failing stage and no stopped stage:
    // reporting one would tell a reader that a settled payment broke somewhere.
    expect(views.some((view) => view.isFailingStage)).toBe(false);
    expect(views.some((view) => view.isStoppedStage)).toBe(false);
    expect(views.map((view) => view.status)).toEqual(["ok", "ok", "ok", "ok", "ok", "ok"]);
  });
});

describe("stageStatuses", () => {
  it("keys the statuses by stage name", () => {
    expect(stageStatuses(makeDiagnosis({ stage: "sign", outcome: "failed" }))).toEqual({
      challenge: "ok",
      sign: "failed",
      verify: "not_reached",
      settle: "not_reached",
      confirm: "not_reached",
      deliver: "not_reached",
    });
  });
});
