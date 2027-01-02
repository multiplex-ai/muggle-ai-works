/** Inspectors for the two families whose loaders already hold each file to its schema. */

import * as fs from "node:fs";
import * as path from "node:path";

import { loadDeterministicCases } from "../../never-block-eval/src/caseLoader.js";
import { DETERMINISTIC_CASES_PATH_SEGMENTS } from "../../never-block-eval/src/constants.js";
import { TASTE_EVAL_RESULTS_FILE_SUFFIX, TASTE_EVAL_SCENARIOS_BRAIN_SUBPATH } from "../../taste-check-eval/src/constants.js";
import { loadTasteEvalSuites } from "../../taste-check-eval/src/scenario-loader.js";
import { NEVER_BLOCK_CASE_SHAPE, TASTE_SUITE_SHAPE } from "./known-fields.js";
import { listIgnoredFieldProblems, listLoadProblems } from "./suite-files.js";
import type { FieldShape } from "./types.js";

function listDirectoryProblems(directory: string, shape: FieldShape, loadAll: () => unknown[]): string[] {
  const loadProblems = listLoadProblems(() => {
    if (loadAll().length === 0) throw new Error(`nothing in ${directory}`);
  });
  if (loadProblems.length > 0) return loadProblems;
  return fs
    .readdirSync(directory)
    .filter((fileName) => fileName.endsWith(".json") && !fileName.endsWith(TASTE_EVAL_RESULTS_FILE_SUFFIX))
    .flatMap((fileName) => listIgnoredFieldProblems(path.join(directory, fileName), shape, fileName));
}

/** The problems in the never-block cases. */
export function inspectNeverBlockCases(brainDir: string): string[] {
  const casesDir = path.join(brainDir, ...DETERMINISTIC_CASES_PATH_SEGMENTS);
  return listDirectoryProblems(casesDir, NEVER_BLOCK_CASE_SHAPE, () => loadDeterministicCases(brainDir));
}

/** The problems in the taste-check suites. */
export function inspectTasteSuites(brainDir: string): string[] {
  const scenariosDir = path.join(brainDir, ...TASTE_EVAL_SCENARIOS_BRAIN_SUBPATH);
  return listDirectoryProblems(scenariosDir, TASTE_SUITE_SHAPE, () => loadTasteEvalSuites(scenariosDir, []));
}
