/**
 * The explorer's six-stage pipeline is the shared package's pipeline.
 *
 * The assertions run through the explorer's re-export, so the explorer keeps
 * proving that its pipeline is the one `@x402-lens/ui` publishes.
 */

import { STAGES } from "@x402-lens/core";
import { describe, expect, it } from "vitest";

import { pipelineFor, stageStatuses } from "../src/pipeline.js";
import { makeDiagnosis } from "./helpers/diagnosis.js";

describe("the explorer re-exports the shared pipeline", () => {
  it("is the same function object the ui package exports", async () => {
    const ui = await import("@x402-lens/ui");
    expect(pipelineFor).toBe(ui.pipelineFor);
    expect(stageStatuses).toBe(ui.stageStatuses);
  });

  it("renders the six spec stages in the spec's order", () => {
    const stages = pipelineFor(makeDiagnosis()).map((view) => view.stage);
    expect(stages).toEqual(["challenge", "sign", "verify", "settle", "confirm", "deliver"]);
    expect(stages).toEqual([...STAGES]);
  });

  it("shows settlement_pending as pending, never as failed", () => {
    const views = pipelineFor(makeDiagnosis({ stage: "confirm", outcome: "settlement_pending" }));
    expect(views.some((view) => view.status === "failed")).toBe(false);
  });
});
