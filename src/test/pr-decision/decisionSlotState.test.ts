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
      ticketRef: null,
    });
  });

  it("takes the last Spec document line, so one copied from another slot's block never wins", () => {
    const stateText = [
      "## Pre-flight answers",
      "- Spec document: docs/specs/build.md",
      "- Working tree: /home/me/wt/build",
      "- Spec document: docs/designs/fix-login.md",
      "- Working tree: /home/me/wt/design",
    ].join("\n");
    expect(parseDecisionSlotState(stateText).specDocumentPath).toBe("docs/designs/fix-login.md");
  });

  it("reads none, or no Pre-flight answers, as no spec document", () => {
    expect(parseDecisionSlotState("## Pre-flight answers\n- Spec document: none\n").specDocumentPath).toBeNull();
    expect(parseDecisionSlotState("- Spec document: docs/x.md\n").specDocumentPath).toBeNull();
  });
});

describe("parseDecisionSlotState ticket", () => {
  it("reads a Linear issue URL under Pre-flight answers as its identifier", () => {
    const stateText = "## Pre-flight answers\n- Ticket: https://linear.app/x/issue/ENG-9/y\n";
    expect(parseDecisionSlotState(stateText).ticketRef).toBe("ENG-9");
  });

  it("reads the Ticket line the way the Spec document line is read: bold, indented, any bullet or case", () => {
    const bold = "## Pre-flight answers\n- **Ticket:** https://linear.app/x/issue/ENG-9/y\n";
    expect(parseDecisionSlotState(bold).ticketRef).toBe("ENG-9");
    expect(parseDecisionSlotState("## Pre-flight answers\n  - Ticket: ENG-9\n").ticketRef).toBe("ENG-9");
    expect(parseDecisionSlotState("## Pre-flight answers\n* ticket: ENG-9\n").ticketRef).toBe("ENG-9");
  });

  it("reads no Ticket line, or none, as no ticket", () => {
    expect(parseDecisionSlotState("## Pre-flight answers\n- Spec document: none\n").ticketRef).toBeNull();
    expect(parseDecisionSlotState("## Pre-flight answers\n- Ticket: none\n").ticketRef).toBeNull();
    expect(parseDecisionSlotState("- Ticket: ENG-9\n").ticketRef).toBeNull();
  });

  it("takes the last Ticket line, so one copied from another slot's block never wins", () => {
    const stateText = "## Pre-flight answers\n- Ticket: ENG-1\n- Working tree: /wt/x\n- Ticket: ENG-2\n";
    expect(parseDecisionSlotState(stateText).ticketRef).toBe("ENG-2");
  });
});
