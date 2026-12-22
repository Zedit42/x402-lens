import { describe, expect, it } from "vitest";

import { outcomeKind, outcomeLabel, retryableLabel } from "../src/labels.js";

describe("outcome labels", () => {
  it("distinguishes the three outcomes in words, not only in colour", () => {
    const pending = outcomeLabel("settlement_pending");
    const failed = outcomeLabel("failed");
    const ok = outcomeLabel("ok");
    expect(pending).not.toBe(failed);
    expect(pending).toContain("settlement_pending");
    expect(pending).toContain("not settled yet");
    expect(failed).not.toContain("settlement_pending");
    expect(ok).toContain("settled");
    expect(new Set([pending, failed, ok]).size).toBe(3);
  });

  it("writes retryable as a word on both sides", () => {
    expect(retryableLabel(true)).toBe("retryable: yes");
    expect(retryableLabel(false)).toBe("retryable: no");
  });

  it("gives settlement_pending the pending badge, never the failed one", () => {
    expect(outcomeKind("settlement_pending")).toBe("pending");
    expect(outcomeKind("failed")).toBe("failed");
    expect(outcomeKind("ok")).toBe("ok");
  });
});
