import { describe, it, expect } from "vitest";
import { fileURLToPath } from "node:url";

import { jobBodiesById, readWorkflowLines, stepsOf, topLevelBlock } from "./workflow-structure.js";

const workflowPath = fileURLToPath(new URL("../../../.github/workflows/harness-eval.yml", import.meta.url));
const scopeActionPath = fileURLToPath(new URL("../../../.github/actions/resolve-harness-eval-scope/action.yml", import.meta.url));

// Intended for master's branch protection. Renaming the job without updating the
// protection leaves the old check pending and blocks every PR.
const requiredHarnessEvalCheck = "harness-install-eval";

// Model-free Load and model-driven Use report without blocking a merge yet.
const advisoryHarnessEvalChecks = ["harness-load-eval", "harness-use-eval"];

const everyHarnessEvalCheck = [requiredHarnessEvalCheck, ...advisoryHarnessEvalChecks];

// The one job that calls a model, and the only secret it may read.
const useEvalCheck = "harness-use-eval";
const useEvalSecret = "GEMINI_API_KEY";

const workflowLines = readWorkflowLines(workflowPath);

describe("harness-eval required checks", () => {
  const jobBodies = jobBodiesById(workflowLines);
  const jobSteps = (jobId: string): string[][] => stepsOf(jobBodies.get(jobId) ?? []);

  it.each(everyHarnessEvalCheck)("defines the job %s", (jobId) => {
    expect(jobBodies.has(jobId)).toBe(true);
  });

  it("defines no harness eval job the checks above do not pin", () => {
    expect([...jobBodies.keys()].sort()).toEqual([...everyHarnessEvalCheck].sort());
  });

  // A job skipped by its own `if:` never reports, so its check stays pending.
  it.each(everyHarnessEvalCheck)("never skips %s at the job level", (jobId) => {
    expect(jobBodies.get(jobId)?.filter((line) => /^ {4}if:/.test(line))).toEqual([]);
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

  // Scoping belongs to the resolver; a job that filtered paths itself would drift from it.
  it.each(everyHarnessEvalCheck)("scopes %s through the shared resolver action", (jobId) => {
    expect(jobSteps(jobId).some((step) => step.some((line) => line.includes("uses: ./.github/actions/resolve-harness-eval-scope")))).toBe(true);
  });

  it("has the resolver action run the scope CLI", () => {
    expect(readWorkflowLines(scopeActionPath).some((line) => line.includes("internal/harness-evals/src/scope/cli.ts"))).toBe(true);
  });

  it("gates no step of the required job", () => {
    expect(jobSteps(requiredHarnessEvalCheck)
      .filter((step) => step.some((line) => /^ {8}if: /.test(line) && !line.includes("always()")))
      .map((step) => step[0].trim())).toEqual([]);
  });

  // No secrets: Dependabot PRs get none, and Install and Load make no model call.
  it.each([requiredHarnessEvalCheck, "harness-load-eval"])("reads no secrets in %s", (jobId) => {
    expect((jobBodies.get(jobId) ?? []).filter((line) => line.includes("${{ secrets."))).toEqual([]);
  });

  // An ungated secret read fails the check on a diff the resolver scoped out of Use.
  it("reads the Use credential only in steps gated on the plan having Use runs", () => {
    const secretSteps = jobSteps(useEvalCheck).filter((step) => step.some((line) => line.includes("${{ secrets.")));
    expect(secretSteps.length).toBeGreaterThan(0);
    for (const secretStep of secretSteps) {
      expect(secretStep.some((line) => /^ {8}if: contains\(steps\.scope\.outputs\.levels, 'use'\)$/.test(line)), secretStep[0]).toBe(true);
    }
  });

  it("reads no secret but the Use credential anywhere in the workflow", () => {
    const readSecrets = workflowLines.flatMap((line) => [...line.matchAll(/\$\{\{ secrets\.(\w+) \}\}/g)].map((secretMatch) => secretMatch[1]));
    expect([...new Set(readSecrets)]).toEqual([useEvalSecret]);
  });
});
