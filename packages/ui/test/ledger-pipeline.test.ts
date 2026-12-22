/**
 * The ledger-only pipeline the public web explorer shows.
 *
 * Same six stages as the local explorer, but the web page can only see what the
 * chain recorded. A stage it cannot see must be labelled as unobservable rather
 * than filled in from the outcome: the payment may have passed through it.
 */

import { describe, expect, it } from "vitest";

import { ledgerPipelineFor, stageStatusLabel } from "../src/pipeline.js";
import { makeDiagnosis } from "./helpers.js";

describe("ledgerPipelineFor", () => {
  it("keeps the six spec stages in order and names the unobservable ones", () => {
    const views = ledgerPipelineFor(
      makeDiagnosis({ stage: "confirm", outcome: "ok", cause: null, retryable: false }),
    );
    expect(views.map((view) => view.stage)).toEqual([
      "challenge",
      "sign",
      "verify",
      "settle",
      "confirm",
      "deliver",
    ]);
    expect(views.map((view) => view.status)).toEqual([
      "not_observable",
      "not_observable",
      "not_observable",
      "not_observable",
      "ok",
      "not_observable",
    ]);
  });

  it("shows the settled confirmation as ok and never invents a failure elsewhere", () => {
    const views = ledgerPipelineFor(
      makeDiagnosis({ stage: "confirm", outcome: "ok", cause: null, retryable: false }),
    );
    expect(views.filter((view) => view.isFailingStage)).toEqual([]);
    expect(views.some((view) => view.status === "failed")).toBe(false);
  });

  it("marks a failed on-chain transaction failed at confirm, with no other stage touched", () => {
    const views = ledgerPipelineFor(
      makeDiagnosis({ stage: "confirm", outcome: "failed", cause: "unknown", retryable: false }),
    );
    expect(views.find((view) => view.stage === "confirm")?.status).toBe("failed");
    expect(views.filter((view) => view.status === "ok")).toEqual([]);
  });

  it("shows settlement_pending as pending, never as failed", () => {
    const views = ledgerPipelineFor(
      makeDiagnosis({
        stage: "confirm",
        outcome: "settlement_pending",
        cause: "settlement_pending",
        retryable: false,
      }),
    );
    expect(views.find((view) => view.stage === "confirm")?.status).toBe("pending");
    expect(views.some((view) => view.status === "failed")).toBe(false);
  });

  it("has a sentence for the unobservable status, not a bare word", () => {
    expect(stageStatusLabel("not_observable")).toBe("not observable from the ledger");
    expect(stageStatusLabel("not_reached")).toBe("not reached");
    expect(stageStatusLabel("ok")).toBe("ok");
  });
});
