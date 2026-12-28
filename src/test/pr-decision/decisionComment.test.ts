import { describe, expect, it } from "vitest";
import {
  parseDecisionComment,
  parseDecisionMarker,
  readTickedOption,
  renderDecisionComment,
} from "../../pr-decision/decisionComment.js";
import { isMuggleSignedBody } from "../../pr-decision/postSignature.js";
import type { DecisionCommentSpec } from "../../pr-decision/types.js";

const DEADLINE_EPOCH_SECONDS = Date.parse("2026-12-02T18:00:00.000Z") / 1000;

const spec: DecisionCommentSpec = {
  decisionId: "e2e-repair",
  slotSlug: "fix-login",
  question: "Two E2E cases still fail. How should this PR proceed?",
  options: ["Repair again", "Ship with [E2E FAILING]", "Stop the cycle"],
  defaultOption: 2,
  defaultAfterEpochSeconds: DEADLINE_EPOCH_SECONDS,
  blocks: "e2e-decision",
  fallbackReason: null,
};

describe("renderDecisionComment", () => {
  it("opens on the marker and lays out the contract's body", () => {
    const body = renderDecisionComment(spec);
    const lines = body.split("\n");
    expect(lines[0]).toBe("<!-- muggle-decision:v1 id=e2e-repair slot=fix-login -->");
    expect(lines.slice(1, 8)).toEqual([
      "### Muggle AI needs a decision",
      "**Two E2E cases still fail. How should this PR proceed?**",
      "",
      "- [ ] 1. Repair again",
      "- [ ] 2. Ship with [E2E FAILING]",
      "- [ ] 3. Stop the cycle",
      "",
    ]);
    expect(lines[8]).toBe("Blocks: e2e-decision");
    expect(lines[9]).toBe("Default: 2 — Ship with [E2E FAILING] (taken automatically after 2026-12-02T18:00:00.000Z)");
    expect(lines[10]).toBe("Answer by ticking one box, or reply `/muggle <n>` (or `/muggle other: <text>`).");
  });

  it("notes a fallback between the default and the answer line", () => {
    const lines = renderDecisionComment({ ...spec, fallbackReason: "no one can answer in chat during this run" }).split("\n");
    expect(lines.slice(9, 12)).toEqual([
      "Default: 2 — Ship with [E2E FAILING] (taken automatically after 2026-12-02T18:00:00.000Z)",
      "_Asked here because no one can answer in chat during this run._",
      "Answer by ticking one box, or reply `/muggle <n>` (or `/muggle other: <text>`).",
    ]);
  });

  it("is signed with the loop marker so the watcher never reads it as feedback", () => {
    const body = renderDecisionComment(spec);
    expect(isMuggleSignedBody(body)).toBe(true);
    expect(body).toContain("<!-- muggle-do:bot -->\n🤖 _Posted by `/muggle-do` · [Muggle Works]");
  });

  it("says when a decision waits for its answer", () => {
    expect(renderDecisionComment({ ...spec, defaultAfterEpochSeconds: null })).toContain(
      "Default: 2 — Ship with [E2E FAILING] (no automatic default — this waits for you)",
    );
    expect(renderDecisionComment({ ...spec, defaultOption: null, defaultAfterEpochSeconds: null })).toContain(
      "Default: none (no automatic default — this waits for you)",
    );
  });

  it("keeps a multi-line question or option on its own line", () => {
    const body = renderDecisionComment({ ...spec, question: "Ship?\nReally?", options: ["Yes\nnow", "No"] });
    expect(body).toContain("**Ship? Really?**");
    expect(body).toContain("- [ ] 1. Yes now");
  });
});

describe("parseDecisionComment", () => {
  it("reads back everything it rendered", () => {
    expect(parseDecisionComment(renderDecisionComment(spec))).toEqual(spec);
    const fallenBack = { ...spec, fallbackReason: "the slot records no spec document" };
    expect(parseDecisionComment(renderDecisionComment(fallenBack))).toEqual(fallenBack);
  });

  it("returns null for a comment whose first line is no marker", () => {
    expect(parseDecisionComment(`Quoting:\n${renderDecisionComment(spec)}`)).toBeNull();
    expect(parseDecisionMarker("/muggle 2")).toBeNull();
  });
});

describe("readTickedOption", () => {
  const body = renderDecisionComment(spec);

  it("reads the one ticked box", () => {
    expect(readTickedOption(body.replace("- [ ] 3.", "- [x] 3."))).toBe(3);
    expect(readTickedOption(body.replace("- [ ] 1.", "- [X] 1."))).toBe(1);
  });

  it("reads nothing when no box or more than one is ticked", () => {
    expect(readTickedOption(body)).toBeNull();
    expect(readTickedOption(body.replace("- [ ] 1.", "- [x] 1.").replace("- [ ] 2.", "- [x] 2."))).toBeNull();
  });
});
