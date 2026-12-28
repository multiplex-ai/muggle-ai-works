import { describe, expect, it } from "vitest";
import { parseDecisionSlotState } from "../../pr-decision/decisionSlotState.js";

describe("parseDecisionSlotState", () => {
  it("reads the spec document under Pre-flight answers and every working tree, in the guardrails' grammar", () => {
    const stateText = [
      "# Session state",
      "",
      "## Pre-flight answers",
      "",
      "- **Spec document:** `docs/specs/fix login.md` (from the design PR)",
      "- **Working tree:** `C:\\wt\\web` (branch users/me/x)",
      "- Worktree: /home/me/wt/api",
      "",
      "## Open decisions",
      "- Spec document: docs/elsewhere.md",
    ].join("\n");
    expect(parseDecisionSlotState(stateText)).toEqual({
      specDocumentPath: "docs/specs/fix login.md",
      workingTreePaths: ["C:\\wt\\web", "/home/me/wt/api"],
    });
  });

  it("reads none, or no Pre-flight answers, as no spec document", () => {
    expect(parseDecisionSlotState("## Pre-flight answers\n- Spec document: none\n").specDocumentPath).toBeNull();
    expect(parseDecisionSlotState("- Spec document: docs/x.md\n").specDocumentPath).toBeNull();
  });
});
