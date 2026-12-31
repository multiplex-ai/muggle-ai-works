/** Reads and checks the suites in a scenarios directory. */

import * as fs from "node:fs";
import { basename, join } from "node:path";

import { SCREENSHOT_FILE_EXTENSION } from "../../../packages/mcps/src/mcp/local/services/run-view/run-view-constants.js";
import { TASTE_PREFERENCE_ID_PATTERN } from "../../../packages/mcps/src/shared/taste-profile/constants.js";
import { TasteApplicationOutcome } from "../../../packages/mcps/src/shared/taste-profile/effect/types.js";
import { TasteDiscipline } from "../../../packages/mcps/src/shared/taste-profile/types.js";
import { fileExtensionOf } from "../../../src/taste-check/artifact-discipline.js";
import { TASTE_IMAGE_MEDIA_TYPES, TASTE_VIDEO_EXTENSIONS } from "../../../src/taste-check/constants.js";
import { TASTE_EVAL_EXPECTED_OUTCOMES, TASTE_EVAL_RESULTS_FILE_SUFFIX } from "./constants.js";
import {
  TasteEvalShapeKind,
  TasteEvalTrigger,
  type ILoadedTasteEvalSuite,
  type ITasteEvalPicture,
  type ITasteEvalScenario,
  type ITasteEvalShape,
  type ITasteEvalSuite,
} from "./types.js";

function listShapeProblems(shape: ITasteEvalShape, shapeLabel: string): string[] {
  if (shape.kind === TasteEvalShapeKind.Box) return (shape.width ?? 0) > 0 && (shape.height ?? 0) > 0 ? [] : [`${shapeLabel}: a Box needs a width and a height`];
  if (shape.kind === TasteEvalShapeKind.Text) return shape.text && (shape.size ?? 0) > 0 ? [] : [`${shapeLabel}: a Text needs its text and a size`];
  return [`${shapeLabel}: unknown kind "${String(shape.kind)}"`];
}

function listPictureProblems(picture: ITasteEvalPicture, pictureLabel: string, outputPath: string): string[] {
  const extension = fileExtensionOf(outputPath);
  const isVideo = TASTE_VIDEO_EXTENSIONS.includes(extension);
  const problems = picture.shapes.flatMap((shape, shapeIndex) => listShapeProblems(shape, `${pictureLabel} shape ${shapeIndex + 1}`));
  if (!(picture.width > 0 && picture.height > 0)) problems.push(`${pictureLabel} needs a width and a height`);
  if (!isVideo && !Object.hasOwn(TASTE_IMAGE_MEDIA_TYPES, extension)) problems.push(`${pictureLabel} is drawn into ${outputPath}, which is no image or video`);
  if (isVideo && !((picture.durationSeconds ?? 0) > 0)) problems.push(`${pictureLabel} is a video and needs its durationSeconds`);
  return problems;
}

function listArtifactProblems(scenario: ITasteEvalScenario, suiteDiscipline: TasteDiscipline): string[] {
  const { artifact } = scenario;
  const problems: string[] = [];
  const isPublishing = artifact.trigger === TasteEvalTrigger.Command && artifact.path === undefined;
  if (!Object.values(TasteEvalTrigger).includes(artifact.trigger)) problems.push(`unknown trigger "${String(artifact.trigger)}"`);
  if (artifact.trigger === TasteEvalTrigger.Command && !artifact.command) problems.push("a Command artifact needs its command");
  if (artifact.trigger === TasteEvalTrigger.LocalRun && (artifact.screens ?? []).length === 0) problems.push("a LocalRun artifact needs its screens");
  const needsFile = artifact.trigger !== TasteEvalTrigger.LocalRun && !isPublishing;
  const hasOneContent = (artifact.text === undefined) !== (artifact.picture === undefined);
  if (needsFile && (!artifact.path || !hasOneContent)) problems.push("the artifact needs a path and exactly one of text or picture");
  // General joins every check but is never an artifact's own discipline, so its scenarios name the one they ride on.
  if (suiteDiscipline === TasteDiscipline.General && (!artifact.discipline || artifact.discipline === TasteDiscipline.General)) {
    problems.push("a General scenario names the discipline its artifact is recorded under");
  }
  if (artifact.picture && artifact.path) problems.push(...listPictureProblems(artifact.picture, "the picture", artifact.path));
  (artifact.screens ?? []).forEach((screen, screenIndex) => {
    problems.push(...listPictureProblems(screen, `screen ${screenIndex + 1}`, `screen${SCREENSHOT_FILE_EXTENSION}`));
  });
  return problems;
}

function listExpectationProblems(scenario: ITasteEvalScenario): string[] {
  const problems: string[] = [];
  const rowIds = scenario.rows.map((row) => row.id);
  if (new Set(rowIds).size !== rowIds.length) problems.push("row ids repeat");
  // The profile store gives any other id a new one, which the expectation would no longer name.
  for (const rowId of rowIds.filter((candidateId) => !TASTE_PREFERENCE_ID_PATTERN.test(candidateId))) {
    problems.push(`row id ${rowId} is not tp_ plus 12 lowercase hex characters`);
  }
  const expectedIds = [...Object.keys(scenario.expect.outcomes), ...scenario.expect.outOfScope];
  for (const rowId of rowIds) {
    const timesNamed = expectedIds.filter((expectedId) => expectedId === rowId).length;
    if (timesNamed !== 1) problems.push(`row ${rowId} must be named once across outcomes and outOfScope, not ${timesNamed} times`);
  }
  for (const expectedId of expectedIds) {
    if (!rowIds.includes(expectedId)) problems.push(`the expectation names ${expectedId}, which is no row`);
  }
  for (const [rowId, outcome] of Object.entries(scenario.expect.outcomes)) {
    if (!TASTE_EVAL_EXPECTED_OUTCOMES.includes(outcome)) problems.push(`row ${rowId} expects "${outcome}", not one of ${TASTE_EVAL_EXPECTED_OUTCOMES.join(", ")}`);
  }
  for (const rowId of Object.keys(scenario.expect.showsMentions ?? {})) {
    if (scenario.expect.outcomes[rowId] !== TasteApplicationOutcome.Violated) problems.push(`showsMentions names ${rowId}, which is not expected Violated`);
  }
  return problems;
}

/**
 * What is wrong with a scenario: an artifact its trigger cannot make, a picture that cannot be drawn, a General
 * scenario that names no discipline to ride on, a row the expectation leaves out or names twice.
 * @param scenario - The scenario.
 * @param suiteDiscipline - The discipline its suite covers.
 * @returns One line per problem; empty when it can run.
 */
export function listTasteEvalScenarioProblems(scenario: ITasteEvalScenario, suiteDiscipline: TasteDiscipline): string[] {
  return [...listArtifactProblems(scenario, suiteDiscipline), ...listExpectationProblems(scenario)];
}

/**
 * One suite file, checked.
 * @param filePath - The suite file, `<Discipline>.json`.
 * @returns The suite.
 * @throws When the suite is malformed: an unknown discipline, a file named for another one, repeated scenario names,
 * or a scenario that cannot run.
 */
export function loadTasteEvalSuiteFile(filePath: string): ILoadedTasteEvalSuite {
  const fileName = basename(filePath);
  const suite = JSON.parse(fs.readFileSync(filePath, "utf-8")) as ITasteEvalSuite;
  if (!Object.values(TasteDiscipline).includes(suite.discipline)) throw new Error(`${fileName}: unknown discipline "${String(suite.discipline)}"`);
  if (basename(fileName, ".json") !== suite.discipline) throw new Error(`${fileName}: holds the ${suite.discipline} suite; name it ${suite.discipline}.json`);
  const scenarioNames = suite.scenarios.map((scenario) => scenario.name);
  const problems = [
    ...(new Set(scenarioNames).size === scenarioNames.length ? [] : [`${fileName}: scenario names repeat`]),
    ...suite.scenarios.flatMap((scenario) =>
      listTasteEvalScenarioProblems(scenario, suite.discipline).map((problem) => `${fileName} › ${scenario.name}: ${problem}`),
    ),
  ];
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return { suite: suite, filePath: filePath };
}

/**
 * Every suite in a scenarios directory, narrowed to the disciplines and the scenario asked for.
 * @param scenariosDir - The directory.
 * @param disciplines - Disciplines to keep, ignoring case; empty keeps every one.
 * @param scenarioName - The one scenario to keep, when given.
 * @returns The suites; empty when the directory does not exist.
 * @throws When a suite is malformed (see {@link loadTasteEvalSuiteFile}).
 */
export function loadTasteEvalSuites(scenariosDir: string, disciplines: readonly string[], scenarioName?: string): ILoadedTasteEvalSuite[] {
  if (!fs.existsSync(scenariosDir)) return [];
  const wantedDisciplines = disciplines.map((discipline) => discipline.toLowerCase());
  return fs
    .readdirSync(scenariosDir)
    .filter((fileName) => fileName.endsWith(".json") && !fileName.endsWith(TASTE_EVAL_RESULTS_FILE_SUFFIX))
    .sort()
    .flatMap((fileName) => {
      const loadedSuite = loadTasteEvalSuiteFile(join(scenariosDir, fileName));
      if (wantedDisciplines.length > 0 && !wantedDisciplines.includes(loadedSuite.suite.discipline.toLowerCase())) return [];
      const scenarios = loadedSuite.suite.scenarios.filter((scenario) => scenarioName === undefined || scenario.name === scenarioName);
      return scenarios.length === 0 ? [] : [{ ...loadedSuite, suite: { ...loadedSuite.suite, scenarios: scenarios } }];
    });
}
