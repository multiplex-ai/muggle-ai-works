import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { getLocalQaTools, getQaTools } from "../../../packages/mcps/src/index.js";
import { buildToolInputJsonSchema } from "../../../packages/mcps/src/shared/tool-input-schema/tool-input-schema.js";
import { createSkillGetTool, listServedSkills } from "../../../src/server/skill-resources/skill-resources.js";
import { isNegativeUseScenario, loadUseScenarios, parseUseScenarios, selectUseScenarios } from "../src/use/scenarios.js";
import type { IPositiveUseScenario } from "../src/use/types.js";

const skillsDirectory = fileURLToPath(new URL("../../../plugin/skills/", import.meta.url));
const shippedScenarios = loadUseScenarios();
const positiveScenarios = shippedScenarios.filter((scenario): scenario is IPositiveUseScenario => !isNegativeUseScenario(scenario));
const toolsByName = new Map([...getQaTools(), ...getLocalQaTools(), createSkillGetTool()].map((tool) => [tool.name, tool]));

describe("shipped Use scenarios", () => {
  it("targets only skills that exist in plugin/skills and the server serves", () => {
    const servedSkillNames = listServedSkills(skillsDirectory).map((servedSkill) => servedSkill.name);
    for (const scenario of positiveScenarios) {
      expect(existsSync(path.join(skillsDirectory, scenario.expectedSkill, "SKILL.md")), scenario.id).toBe(true);
      expect(servedSkillNames, scenario.id).toContain(scenario.expectedSkill);
    }
  });

  it("covers each entry skill with two prompts, plus at least three negatives", () => {
    const promptCountBySkill = new Map<string, number>();
    positiveScenarios.forEach((scenario) => promptCountBySkill.set(scenario.expectedSkill, (promptCountBySkill.get(scenario.expectedSkill) ?? 0) + 1));
    for (const entrySkill of ["muggle-test", "muggle-test-feature-local", "muggle-browser-task", "muggle-pr-visual-walkthrough"]) {
      expect(promptCountBySkill.get(entrySkill), entrySkill).toBeGreaterThanOrEqual(2);
    }
    expect(shippedScenarios.filter(isNegativeUseScenario).length).toBeGreaterThanOrEqual(3);
  });

  it("expects a first call to a real tool, with argument keys that tool's input schema declares", () => {
    for (const scenario of positiveScenarios) {
      const expectedTool = toolsByName.get(scenario.expectedFirstTool);
      expect(expectedTool, scenario.id).toBeDefined();
      const inputJsonSchema = buildToolInputJsonSchema(expectedTool!.inputSchema as Parameters<typeof buildToolInputJsonSchema>[0]) as { properties?: Record<string, unknown>; };
      for (const argumentKey of scenario.requiredArgumentKeys) expect(Object.keys(inputJsonSchema.properties ?? {}), scenario.id).toContain(argumentKey);
    }
  });
});

describe("parseUseScenarios", () => {
  const positiveScenario = { id: "p", prompt: "test it", expectedSkill: "muggle-test", expectedFirstTool: "muggle-remote-auth-status", requiredArgumentKeys: [] };
  const negativeScenario = { id: "n", prompt: "explain closures", isNegative: true };

  it("accepts positive and negative scenarios", () => {
    expect(parseUseScenarios({ scenarios: [positiveScenario, negativeScenario] })).toEqual([positiveScenario, negativeScenario]);
  });

  it.each([
    ["an empty scenario list", { scenarios: [] }],
    ["a positive scenario missing its first tool", { scenarios: [{ ...positiveScenario, expectedFirstTool: undefined }] }],
    ["a negative scenario that also names a skill", { scenarios: [{ ...negativeScenario, expectedSkill: "muggle-test" }] }],
    ["isNegative set to false", { scenarios: [{ id: "x", prompt: "y", isNegative: false }] }],
    ["a blank prompt", { scenarios: [{ ...negativeScenario, prompt: "  " }] }],
    ["a repeated id", { scenarios: [negativeScenario, { ...negativeScenario }] }],
    ["an unknown key", { scenarios: [{ ...positiveScenario, model: "x" }] }],
  ])("rejects %s", (_label, scenarioFile) => {
    expect(() => parseUseScenarios(scenarioFile)).toThrow(/Invalid Use scenario file/);
  });
});

describe("selectUseScenarios", () => {
  it("runs every scenario, negatives included, when nothing narrows the run", () => {
    expect(selectUseScenarios(shippedScenarios)).toEqual(shippedScenarios);
  });

  it("runs only the target skills' scenarios, without negatives, on a skill change", () => {
    const selectedScenarios = selectUseScenarios(shippedScenarios, ["muggle-browser-task"]);
    expect(selectedScenarios.length).toBeGreaterThan(0);
    expect(selectedScenarios.every((scenario) => !isNegativeUseScenario(scenario) && scenario.expectedSkill === "muggle-browser-task")).toBe(true);
  });

  it("runs nothing for a changed skill no scenario targets", () => {
    expect(selectUseScenarios(shippedScenarios, ["muggle-upgrade"])).toEqual([]);
  });
});
