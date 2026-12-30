import { describe, expect, it } from "vitest";
import { parseSlotProjectId } from "../../pr-decision/decisionSlotProject.js";
import { parseDecisionSlotState } from "../../pr-decision/decisionSlotState.js";

const WEB_PROJECT_ID = "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f";
const API_PROJECT_ID = "9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";

const stateWithProjects = (projectLines: string[]): string =>
  [
    "# Session state",
    "",
    "## Pre-flight answers",
    "",
    "- Validation: local-e2e",
    "- Muggle Test projects:",
    ...projectLines,
    "- Test credentials: existing",
    "",
    "## Open decisions",
    `  - web @ local → Elsewhere (${API_PROJECT_ID}) [http://localhost:4000] — routing note`,
  ].join("\n");

describe("parseSlotProjectId", () => {
  it("reads the one project the slot's resolved lines name", () => {
    const stateText = stateWithProjects([
      `  - web @ local → Acme Web (${WEB_PROJECT_ID}) [http://localhost:3000] — routing note`,
      `  - uncovered @ local → Acme Web (${WEB_PROJECT_ID}) [http://localhost:3000] — URL match`,
    ]);
    expect(parseSlotProjectId(stateText)).toBe(WEB_PROJECT_ID);
  });

  it("takes the resolved project beside an open line", () => {
    const stateText = stateWithProjects([
      `  - web @ local → Acme Web (${WEB_PROJECT_ID}) [http://localhost:3000] — routing note`,
      "  - uncovered @ local → open: two candidates, default Acme Web",
    ]);
    expect(parseSlotProjectId(stateText)).toBe(WEB_PROJECT_ID);
  });

  it("reads a provisional pre-flight pick as resolved", () => {
    const stateText = stateWithProjects([
      `  - uncovered @ local → Acme Web (${WEB_PROJECT_ID}) [http://localhost:3000] — provisional: URL match`,
    ]);
    expect(parseSlotProjectId(stateText)).toBe(WEB_PROJECT_ID);
  });

  it("is null when every line is open", () => {
    expect(parseSlotProjectId(stateWithProjects(["  - uncovered @ local → open: no candidate"]))).toBeNull();
  });

  it("is null when the lines name several different projects", () => {
    const stateText = stateWithProjects([
      `  - web @ local → Acme Web (${WEB_PROJECT_ID}) [http://localhost:3000] — routing note`,
      `  - api @ local → Acme API (${API_PROJECT_ID}) [http://localhost:4000] — routing note`,
    ]);
    expect(parseSlotProjectId(stateText)).toBeNull();
  });

  it("is null when two fields name different projects, as a multi-repo slot's per-repo fields can", () => {
    const stateText = [
      "## Pre-flight answers",
      "- Muggle Test projects:",
      `  - web @ local → Acme Web (${WEB_PROJECT_ID}) [http://localhost:3000] — routing note`,
      "- Working tree: /home/me/wt/web",
      "- Muggle Test projects:",
      `  - api @ local → Acme API (${API_PROJECT_ID}) [http://localhost:4000] — routing note`,
      "- Working tree: /home/me/wt/api",
    ].join("\n");
    expect(parseSlotProjectId(stateText)).toBeNull();
  });

  it("reads one project when every field names it", () => {
    const stateText = [
      "## Pre-flight answers",
      "- Muggle Test projects:",
      `  - uncovered @ local → Acme Web (${WEB_PROJECT_ID}) [http://localhost:3000] — provisional: URL match`,
      "- Muggle Test projects:",
      `  - web @ local → Acme Web (${WEB_PROJECT_ID}) [http://localhost:3000] — routing note`,
    ].join("\n");
    expect(parseSlotProjectId(stateText)).toBe(WEB_PROJECT_ID);
  });

  it("is null with no Muggle Test projects field, or one outside Pre-flight answers", () => {
    expect(parseSlotProjectId("## Pre-flight answers\n- Validation: unit-only\n")).toBeNull();
    expect(parseSlotProjectId(`- Muggle Test projects:\n  - web @ local → Acme Web (${WEB_PROJECT_ID}) [x] — note\n`)).toBeNull();
    expect(parseSlotProjectId("")).toBeNull();
  });

  it("reads CRLF state files", () => {
    const stateText = stateWithProjects([`  - web @ local → Acme Web (${WEB_PROJECT_ID}) [http://localhost:3000] — note`]);
    expect(parseSlotProjectId(stateText.replace(/\n/g, "\r\n"))).toBe(WEB_PROJECT_ID);
  });

  it("is carried on the decision slot state", () => {
    const stateText = stateWithProjects([`  - web @ local → Acme Web (${WEB_PROJECT_ID}) [http://localhost:3000] — note`]);
    expect(parseDecisionSlotState(stateText).projectId).toBe(WEB_PROJECT_ID);
  });
});
