import { describe, it, expect } from "vitest";
import { fileURLToPath } from "node:url";

import { jobBodiesById as readJobBodies, readWorkflowLines, stepsOf, topLevelBlock as readTopLevelBlock } from "./workflow-structure.js";

const workflowPath = fileURLToPath(
  new URL("../../../.github/workflows/skill-eval.yml", import.meta.url),
);

// Mirrors master's branch protection. Renaming one of these jobs without
// updating the protection leaves the old check pending and blocks every PR.
const requiredEvalChecks = ["skill-gate-eval", "agent-gate-eval", "skill-routing-eval", "never-block-eval"];

// LLM eval jobs that report without blocking a merge yet.
const advisoryEvalChecks = ["muggle-do-eval", "taste-check-eval"];

const workflowLines = readWorkflowLines(workflowPath);
const topLevelBlock = (key: string): string[] => readTopLevelBlock(workflowLines, key);

describe("skill-eval required checks", () => {
  const jobBodies = readJobBodies(workflowLines);

  it.each(requiredEvalChecks)("defines the required job %s", (jobId) => {
    expect(jobBodies.has(jobId)).toBe(true);
  });

  // A job skipped by its own `if:` never reports, so its required check stays pending.
  it.each(requiredEvalChecks)("never skips %s at the job level", (jobId) => {
    expect(jobBodies.get(jobId)?.filter((line) => /^ {4}if:/.test(line))).toEqual([]);
  });

  it("triggers on every pull request regardless of the paths it touches", () => {
    expect(topLevelBlock("on").filter((line) => /^\s+paths(-ignore)?:/.test(line))).toEqual([]);
  });

  // Dependabot PRs get no Actions secrets, so an ungated secret read fails the
  // check on a diff the eval would have scoped out.
  it.each([...requiredEvalChecks, ...advisoryEvalChecks])("reads secrets in %s only once scope says the eval runs", (jobId) => {
    const ungatedSecretSteps = stepsOf(jobBodies.get(jobId) ?? [])
      .filter((step) => step.some((line) => line.includes("${{ secrets.")))
      .filter(
        (step) =>
          !step.some((line) => /^ {8}if: .*steps\.scope\.outputs\.should_run == 'true'/.test(line)),
      )
      .map((step) => step[0].trim());
    expect(ungatedSecretSteps).toEqual([]);
  });

  // A scoped-out run that printed nothing would read exactly like a clean pass.
  it("has muggle-do-eval say how many runs it skipped when scoped out", () => {
    expect(jobBodies.get("muggle-do-eval")?.some((line) => line.includes("MUGGLE_DO_RUNS_SCOPED:"))).toBe(true);
  });

  // A never-block path changed alone must still run that tier, and its behavioral scenarios.
  it.each(["never-block-eval", "agent-gate-eval", "muggle-do-eval"])("scopes %s by NEVER_BLOCK_PATH_PREFIXES", (jobId) => {
    expect(jobBodies.get(jobId)?.some((line) => line.includes("$NEVER_BLOCK_PATH_PREFIXES"))).toBe(true);
  });

  it("declares the never-block paths once, for every job", () => {
    expect(topLevelBlock("env").some((line) => /^ {2}NEVER_BLOCK_PATH_PREFIXES: .*plugin\/scripts\/pr-watch- /.test(line))).toBe(true);
  });

  // The agent loop names each suite with --agent, which refuses a skill target.
  it("keeps skill suites out of the agent-gate-eval loop", () => {
    expect(jobBodies.get("agent-gate-eval")?.some((line) => line.includes('if [ "$kind" != "agent" ]; then'))).toBe(true);
  });
});
