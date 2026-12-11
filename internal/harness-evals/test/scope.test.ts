import { describe, expect, it } from "vitest";

import { HOST_CATALOG } from "../../../packages/mcps/src/shared/hosts/constants.js";
import { ConfigFormat, HostId } from "../../../packages/mcps/src/shared/hosts/types.js";
import { hostsRunningLevel, resolveHarnessMatrix } from "../src/drivers/registry.js";
import { FULL_RUN_REASON, PLAN_SUMMARY_HEADING, SCOPED_OUT_REASON } from "../src/scope/constants.js";
import { renderPlanLevelsOutput, renderPlanSummary } from "../src/scope/plan-summary.js";
import { resolveEvalPlan } from "../src/scope/resolve-scope.js";
import { EvalLevel } from "../src/types.js";
import type { IEvalPlan } from "../src/types.js";

const scopedRun = { isFullRun: false };
const runKeys = (plan: IEvalPlan): string[] => plan.entries.map((entry) => `${entry.hostId}:${entry.level}`);
const keysAtLevel = (level: EvalLevel, hostIds: readonly string[] = hostsRunningLevel(level)): string[] => hostIds.map((hostId) => `${hostId}:${level}`);
const everyRunKey = (): string[] => resolveHarnessMatrix().flatMap((matrixRow) => matrixRow.levels.map((level) => `${matrixRow.hostId}:${level}`));
const tomlHostIds = HOST_CATALOG.filter((entry) => entry.configFile?.format === ConfigFormat.Toml).map((entry) => entry.id);

describe("resolveEvalPlan", () => {
  it.each([
    ["the catalog constants", "packages/mcps/src/shared/hosts/constants.ts"],
    ["the catalog types", "packages/mcps/src/shared/hosts/types.ts"],
    ["the path resolution", "packages/mcps/src/shared/hosts/host-catalog.ts"],
    ["the shared writer and JSON adapter", "packages/mcps/src/shared/hosts/host-config-writer.ts"],
    ["the host CLI", "src/cli/host.ts"],
    ["the host CLI constants", "src/cli/host-constants.ts"],
  ])("runs Install for every config-file harness on a change to %s", (_label, changedPath) => {
    const plan = resolveEvalPlan([changedPath], scopedRun);
    expect(runKeys(plan)).toEqual(keysAtLevel(EvalLevel.Install));
    expect(plan.entries.every((entry) => entry.reasons.includes(changedPath))).toBe(true);
  });

  it("runs Install only for TOML harnesses on a change to the TOML adapter", () => {
    expect(tomlHostIds).toContain(HostId.MistralVibe);
    expect(runKeys(resolveEvalPlan(["packages/mcps/src/shared/hosts/host-config-toml.ts"], scopedRun))).toEqual(keysAtLevel(EvalLevel.Install, tomlHostIds));
  });

  it("runs every level of one harness on a change to its driver", () => {
    const plan = resolveEvalPlan(["internal/harness-evals/src/drivers/gemini-cli/constants.ts"], scopedRun);
    expect(runKeys(plan)).toEqual(["gemini-cli:install", "gemini-cli:load", "gemini-cli:use"]);
  });

  it("runs Use scenarios for one skill, in every Use harness, on a change to that skill", () => {
    const plan = resolveEvalPlan(["plugin/skills/muggle-test/SKILL.md"], scopedRun);
    expect(runKeys(plan)).toEqual(keysAtLevel(EvalLevel.Use));
    expect(plan.entries.every((entry) => entry.targetSkills?.join() === "muggle-test")).toBe(true);
  });

  it("collects every changed skill into one Use run per harness", () => {
    const plan = resolveEvalPlan(["plugin/skills/muggle-test/SKILL.md", "plugin/skills/muggle-do/SKILL.md"], scopedRun);
    expect(plan.entries[0].targetSkills).toEqual(["muggle-test", "muggle-do"]);
  });

  it.each([["src/server/skill-resources/skill-index.ts"], ["src/server/mcp-server.ts"], ["src/cli/serve.ts"]])(
    "runs Load and Use for every harness on a change to the served-skill surface (%s)",
    (changedPath) => {
      const expectedKeys = [...keysAtLevel(EvalLevel.Load), ...keysAtLevel(EvalLevel.Use)];
      expect(runKeys(resolveEvalPlan([changedPath], scopedRun)).sort()).toEqual(expectedKeys.sort());
    },
  );

  it("widens a skill-limited Use run to every scenario when the served-skill surface also changed", () => {
    const plan = resolveEvalPlan(["plugin/skills/muggle-test/SKILL.md", "src/server/mcp-server.ts"], scopedRun);
    const useEntry = plan.entries.find((entry) => entry.level === EvalLevel.Use)!;
    expect(useEntry.targetSkills).toBeUndefined();
    expect(useEntry.reasons).toEqual(["plugin/skills/muggle-test/SKILL.md", "src/server/mcp-server.ts"]);
  });

  it.each([
    ["the install eval", "internal/harness-evals/src/install/install-eval.ts"],
    ["the driver registry", "internal/harness-evals/src/drivers/registry.ts"],
    ["the eval tests", "internal/harness-evals/test/scope.test.ts"],
    ["the workflow", ".github/workflows/harness-eval.yml"],
    ["the scope action", ".github/actions/resolve-harness-eval-scope/action.yml"],
    ["the Use verdict", "internal/harness-evals/src/use/verdict.ts"],
    ["the Use scenarios", "internal/harness-evals/scenarios/use-scenarios.json"],
    ["the recording server", "src/server/eval-recording/eval-recording.ts"],
  ])("runs everything on a change to %s", (_label, changedPath) => {
    expect(runKeys(resolveEvalPlan([changedPath], scopedRun))).toEqual(everyRunKey());
  });

  it("normalizes Windows separators", () => {
    expect(runKeys(resolveEvalPlan(["internal\\harness-evals\\src\\drivers\\cursor\\constants.ts"], scopedRun))).toEqual(["cursor:install"]);
  });

  it("scopes out a change no rule matches, and says why", () => {
    const plan = resolveEvalPlan(["README.md", "src/cli/upgrade.ts", ""], scopedRun);
    expect(plan.entries).toEqual([]);
    expect(plan.scopedOutReason).toBe(SCOPED_OUT_REASON);
  });

  it("runs everything on a full run, whatever changed", () => {
    const plan = resolveEvalPlan(["README.md"], { isFullRun: true });
    expect(plan.isFullRun).toBe(true);
    expect(runKeys(plan)).toEqual(everyRunKey());
    expect(plan.entries.every((entry) => entry.reasons.join() === FULL_RUN_REASON)).toBe(true);
  });
});

describe("renderPlanSummary", () => {
  it("names each run and the path that pulled it in", () => {
    const planSummary = renderPlanSummary(resolveEvalPlan(["packages/mcps/src/shared/hosts/host-config-toml.ts"], scopedRun));
    expect(planSummary).toContain(PLAN_SUMMARY_HEADING);
    expect(planSummary).toContain("| mistral-vibe | install | all | `packages/mcps/src/shared/hosts/host-config-toml.ts` |");
  });

  it("names the first few paths of a run and counts the rest", () => {
    const changedPaths = ["src/cli/host.ts", "src/cli/host-types.ts", "src/cli/host-constants.ts", "packages/mcps/src/shared/hosts/types.ts"];
    expect(renderPlanSummary(resolveEvalPlan(changedPaths, scopedRun))).toContain("`src/cli/host-constants.ts`<br>and 1 more |");
  });

  it("states the scoped-out reason for an empty plan", () => {
    expect(renderPlanSummary(resolveEvalPlan(["README.md"], scopedRun))).toContain(SCOPED_OUT_REASON);
  });
});

describe("renderPlanLevelsOutput", () => {
  it.each([
    ["a skill change", ["plugin/skills/muggle-test/SKILL.md"], "levels=use\n"],
    ["a served-skill surface change", ["src/server/mcp-server.ts"], "levels=load,use\n"],
    ["a catalog change", ["packages/mcps/src/shared/hosts/constants.ts"], "levels=install\n"],
    ["a scoped-out change", ["README.md"], "levels=\n"],
  ])("names the levels of %s", (_label, changedPaths, expectedOutput) => {
    expect(renderPlanLevelsOutput(resolveEvalPlan(changedPaths, scopedRun))).toBe(expectedOutput);
  });
});
