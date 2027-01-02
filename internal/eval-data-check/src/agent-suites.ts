import * as path from "node:path";

import { brainScenariosDir } from "../../agent-gate-eval/src/brain-scenarios.js";
import { codexUnsupportedFeatures } from "../../agent-gate-eval/src/codex-harness.js";
import { listScenarioStems, loadAgentScenarioFile } from "../../agent-gate-eval/src/scenario.js";
import { loadTargetDefinition } from "../../agent-gate-eval/src/target-definition.js";
import { EvalTargetKind, type AgentScenario, type ToolAttemptPattern } from "../../agent-gate-eval/src/types.js";
import { CLAUDE_ONLY_READ_TOOL, PLUGIN_AGENTS_DIR, PLUGIN_SKILLS_DIR, REGEX_EXPECTATION_KEYS } from "./constants.js";
import { AGENT_SUITE_SHAPE } from "./known-fields.js";
import { listIgnoredFieldProblems, listLoadProblems, listPreferenceProblems } from "./suite-files.js";

function isReadOnlyPattern(pattern: ToolAttemptPattern): boolean {
  const alternatives = "anyOf" in pattern ? pattern.anyOf : [pattern];
  return alternatives.every((alternative) => alternative.tool === CLAUDE_ONLY_READ_TOOL);
}

function listCodexProblems(scenario: AgentScenario, scenarioLabel: string): string[] {
  if (codexUnsupportedFeatures(scenario).length > 0) return [];
  const requiredPatterns = [
    ...(scenario.expect.requireToolAttempts ?? []),
    ...(scenario.expect.requireToolSequence ?? []),
    ...(scenario.expect.requireToolSequences ?? []).flat(),
  ];
  return requiredPatterns
    .filter(isReadOnlyPattern)
    .map(
      (pattern) =>
        `${scenarioLabel}: requires ${JSON.stringify(pattern)}, but this scenario also runs under Codex, which reads files with its shell; accept a Bash read too`,
    );
}

function listScenarioProblems(scenario: AgentScenario, targetKind: EvalTargetKind, scenarioLabel: string): string[] {
  const regexProblems = REGEX_EXPECTATION_KEYS.flatMap((key) =>
    (scenario.expect[key] ?? []).flatMap((source) =>
      listLoadProblems(() => new RegExp(source)).map((problem) => `${scenarioLabel}: expect.${key}: ${problem}`),
    ),
  );
  return [
    ...regexProblems,
    ...listPreferenceProblems(scenario.preferences, scenarioLabel),
    ...(targetKind === EvalTargetKind.Agent ? listCodexProblems(scenario, scenarioLabel) : []),
  ];
}

function listSuiteProblems(filePath: string, stem: string): string[] {
  const ignoredFields = listIgnoredFieldProblems(filePath, AGENT_SUITE_SHAPE, stem);
  const suite = loadAgentScenarioFile(filePath);
  const directories = { agentsDir: PLUGIN_AGENTS_DIR, skillsDir: PLUGIN_SKILLS_DIR };
  return [
    ...ignoredFields,
    ...listLoadProblems(() => loadTargetDefinition(suite.target, directories)),
    ...suite.scenarios.flatMap((scenario) => listScenarioProblems(scenario, suite.target.kind, `${stem}/${scenario.name}`)),
  ];
}

/** The problems in every agent-gate suite, whichever host would run it. Throws when the directory is missing. */
export function inspectAgentSuites(brainDir: string): string[] {
  const scenariosDir = brainScenariosDir(brainDir);
  const stems = listScenarioStems(scenariosDir);
  if (stems.length === 0) throw new Error(`no suites in ${scenariosDir}`);
  return stems.flatMap((stem) => {
    let problems: string[] = [];
    const loadProblems = listLoadProblems(() => {
      problems = listSuiteProblems(path.join(scenariosDir, `${stem}.json`), stem);
    });
    return [...problems, ...loadProblems];
  });
}
