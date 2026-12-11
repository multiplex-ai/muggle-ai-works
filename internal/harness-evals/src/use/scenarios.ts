import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { USE_SCENARIOS_RELATIVE_SEGMENTS } from "./constants.js";
import { USE_SCENARIO_FILE_SCHEMA } from "./scenario-schema.js";
import type { INegativeUseScenario, UseScenario } from "./types.js";

/** Whether a scenario must open no skill. */
export function isNegativeUseScenario (scenario: UseScenario): scenario is INegativeUseScenario {
  return scenario.isNegative === true;
}

/**
 * Validated Use scenarios from a parsed scenario file.
 * @throws When the file breaks the schema or repeats a scenario id.
 */
export function parseUseScenarios (scenarioFile: unknown): UseScenario[] {
  const parsedFile = USE_SCENARIO_FILE_SCHEMA.safeParse(scenarioFile);
  if (!parsedFile.success) throw new Error(`Invalid Use scenario file: ${parsedFile.error.message}`);
  const scenarioIds = parsedFile.data.scenarios.map((scenario) => scenario.id);
  const repeatedIds = scenarioIds.filter((scenarioId, index) => scenarioIds.indexOf(scenarioId) !== index);
  if (repeatedIds.length > 0) throw new Error(`Invalid Use scenario file: repeated ids ${repeatedIds.join(", ")}`);
  return parsedFile.data.scenarios;
}

/** The shipped Use scenarios, or those of another file. */
export function loadUseScenarios (
  scenariosPath: string = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", ...USE_SCENARIOS_RELATIVE_SEGMENTS),
): UseScenario[] {
  return parseUseScenarios(JSON.parse(readFileSync(scenariosPath, "utf-8")));
}

/**
 * The scenarios a run owes: with target skills, only the scenarios expecting those skills (negatives guard the
 * whole surface, so they run only when nothing narrows the run); without, every scenario.
 */
export function selectUseScenarios (scenarios: readonly UseScenario[], targetSkills?: readonly string[]): UseScenario[] {
  if (!targetSkills) return [...scenarios];
  return scenarios.filter((scenario) => !isNegativeUseScenario(scenario) && targetSkills.includes(scenario.expectedSkill));
}
