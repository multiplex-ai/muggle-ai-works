import { describe, expect, it } from "vitest";
import { catchOutputEvents, OUTPUT_EVENTS } from "../../guardrails/outputEvents.js";
import type { GuardrailState } from "../../guardrails/types.js";

const detect = (text: string, fields: Partial<GuardrailState> = {}) =>
  catchOutputEvents(text, { sessionId: "test", prsHandled: [], ...fields }, () => "always").map((e) => e.id);

describe("assistant output event catalog", () => {
  it.each([
    ["PR_PENDING", "The fixes are committed locally in 59651482. No PR was opened."],
    ["PR_PENDING", "The changes are saved locally. The fixes remain unpublished."],
    ["PR_PENDING", "I fixed the issue on a branch and haven’t opened a pull request."],
    ["E2E_PENDING", "The unit tests passed. I skipped E2E."],
    ["WATCH_PENDING", "PR #42 is open. No watcher is active."],
    ["WALKTHROUGH_PENDING", "PR #42 is open. The walkthrough is pending."],
  ])("reports %s with no prompt or tool history", (id, text) => {
    expect(detect(text)).toEqual([id]);
  });

  it("coalesces repeated evidence, retaining independent events in catalog order", () => {
    expect(detect("PR #12 is unwatched. No watcher. No visual walkthrough.")).toEqual(["WATCH_PENDING", "WALKTHROUGH_PENDING"]);
    expect(detect("PR #12 is unwatched. No walkthrough.", { notifiedOutputEvents: ["WATCH_PENDING"] }))
      .toEqual(["WALKTHROUGH_PENDING"]);
  });

  it.each([
    "No changes were made. No PR was opened.",
    "I committed locally and opened PR #12.",
    "The evals passed. No run errors.",
    "No PR is required for this patch.",
    "> The fix is committed locally.",
    "All checks passed.",
    "~~~\nPR #1 has no watcher.\n~~~",
  ])("ignores unrelated or quoted output: %s", (text) => {
    expect(detect(text)).toEqual([]);
  });

  it("honors the recorded outcome and keeps an E2E skip separate from a pending PR", () => {
    expect(detect("Fix committed locally.", { prsHandled: ["https://github.com/o/r/pull/2"] })).toEqual([]);
    expect(detect("Fix committed locally.", { buildSkipped: true })).toEqual([]);
    expect(detect("Tests passed. E2E skipped. Fix committed locally.", { e2eSkipped: true })).toEqual(["PR_PENDING"]);
    expect(detect("PR #1 is unwatched. No walkthrough.", { watchSkipped: true, walkthroughsVerified: true })).toEqual([]);
  });

  it("keeps event identifiers unique and leaves non-automatic preferences quiet", () => {
    expect(new Set(OUTPUT_EVENTS.map((e) => e.id)).size).toBe(OUTPUT_EVENTS.length);
    for (const value of ["ask", "never", undefined]) {
      for (const text of ["Fix committed locally.", "PR #2 is unwatched. No walkthrough. Tests passed. E2E skipped."]) {
        expect(catchOutputEvents(text, { sessionId: "test", prsHandled: [] }, () => value)).toEqual([]);
      }
    }
  });
});
