import { describe, it, expect } from "vitest";
import { fileURLToPath } from "node:url";

import { jobBodiesById, readWorkflowLines, stepsOf, topLevelBlock } from "./workflow-structure.js";

const workflowPath = fileURLToPath(new URL("../../../.github/workflows/harness-eval.yml", import.meta.url));

// Intended for master's branch protection. Renaming the job without updating the
// protection leaves the old check pending and blocks every PR.
const requiredHarnessEvalCheck = "harness-install-eval";

const workflowLines = readWorkflowLines(workflowPath);

describe("harness-eval required checks", () => {
  const jobBodies = jobBodiesById(workflowLines);

  it("defines the required job", () => {
    expect(jobBodies.has(requiredHarnessEvalCheck)).toBe(true);
  });

  // A job skipped by its own `if:` never reports, so its required check stays pending.
  it("never skips the job at the job level", () => {
    expect(jobBodies.get(requiredHarnessEvalCheck)?.filter((line) => /^ {4}if:/.test(line))).toEqual([]);
  });

  it("triggers on every pull request regardless of the paths it touches", () => {
    expect(topLevelBlock(workflowLines, "on").filter((line) => /^\s+paths(-ignore)?:/.test(line))).toEqual([]);
  });

  it("runs on pull requests, nightly and on demand", () => {
    const triggerBlock = topLevelBlock(workflowLines, "on").join("\n");
    expect(triggerBlock).toMatch(/pull_request:/);
    expect(triggerBlock).toMatch(/schedule:/);
    expect(triggerBlock).toMatch(/workflow_dispatch:/);
  });

  // Scoping belongs to the resolver; a step gated on paths would drift from it.
  it("scopes through the resolver and gates no step", () => {
    const jobSteps = stepsOf(jobBodies.get(requiredHarnessEvalCheck) ?? []);
    expect(jobSteps.some((step) => step.some((line) => line.includes("internal/harness-evals/src/scope/cli.ts")))).toBe(true);
    expect(jobSteps.filter((step) => step.some((line) => /^ {8}if: /.test(line) && !line.includes("always()"))).map((step) => step[0].trim())).toEqual([]);
  });

  // No secrets: Dependabot PRs get none, and the install level needs none.
  it("reads no secrets", () => {
    expect(workflowLines.filter((line) => line.includes("${{ secrets."))).toEqual([]);
  });
});
