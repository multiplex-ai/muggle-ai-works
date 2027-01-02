import * as fs from "node:fs";
import * as path from "node:path";

import { GATE_SCENARIOS_BRAIN_SUBPATH } from "../../skill-gate-eval/src/constants.js";
import { loadFixtures, loadScenarioFile } from "../../skill-gate-eval/src/scenario.js";
import { PLUGIN_SKILLS_DIR } from "./constants.js";
import { GATE_SUITE_SHAPE } from "./known-fields.js";
import { listIgnoredFieldProblems, listLoadProblems, listPreferenceProblems } from "./suite-files.js";

function listGateProblems(filePath: string, gateLabel: string): string[] {
  const suite = loadScenarioFile(filePath);
  loadFixtures(filePath, suite.fixturesPath);
  const names = suite.scenarios.map((scenario) => scenario.name);
  const isSkillShipped = fs.existsSync(path.join(PLUGIN_SKILLS_DIR, suite.skill, "SKILL.md"));
  return [
    ...listIgnoredFieldProblems(filePath, GATE_SUITE_SHAPE, gateLabel),
    ...(isSkillShipped ? [] : [`${gateLabel}: targets ${suite.skill}, which is no skill`]),
    ...names.filter((name, index) => names.indexOf(name) !== index).map((name) => `${gateLabel}: scenario name "${name}" repeats`),
    ...suite.scenarios.flatMap((scenario) => listPreferenceProblems(scenario.preferences, `${gateLabel}/${scenario.name}`)),
  ];
}

/** The problems in every preference gate's scenarios and the fixtures they name. Throws when there are none. */
export function inspectGateSuites(brainDir: string): string[] {
  const gatesDir = path.join(brainDir, ...GATE_SCENARIOS_BRAIN_SUBPATH);
  const gateNames = fs.readdirSync(gatesDir).filter((name) => fs.existsSync(path.join(gatesDir, name, "scenarios.json")));
  if (gateNames.length === 0) throw new Error(`no scenarios.json under ${gatesDir}`);
  return gateNames.flatMap((gateName) => {
    let problems: string[] = [];
    const loadProblems = listLoadProblems(() => {
      problems = listGateProblems(path.join(gatesDir, gateName, "scenarios.json"), gateName);
    });
    return [...problems, ...loadProblems.map((problem) => `${gateName}: ${problem}`)];
  });
}
