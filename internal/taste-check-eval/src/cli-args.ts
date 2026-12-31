import * as os from "node:os";
import { join, resolve } from "node:path";

import { resolveBrainDir } from "../../skill-gate-eval/src/brain-dir.js";
import { TASTE_EVAL_DEFAULT_CONCURRENCY, TASTE_EVAL_DEFAULT_RUNS, TASTE_EVAL_SCENARIOS_BRAIN_SUBPATH } from "./constants.js";
import type { ITasteEvalCliArgs, ITasteEvalRepRequest } from "./types.js";

const KNOWN_FLAGS = new Set(["brain-dir", "scenarios-dir", "discipline", "scenario", "runs", "concurrency", "results-dir"]);

const USAGE =
  "usage: [--brain-dir <dir> | --scenarios-dir <dir>] [--discipline <A,B>] [--scenario <name>] [--runs <n>] [--concurrency <n>] [--results-dir <dir>]";

function readFlagValues(argv: readonly string[], knownFlags: ReadonlySet<string>, usage: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    const flagName = argument.startsWith("--") ? argument.slice(2) : "";
    if (!knownFlags.has(flagName)) throw new Error(`unknown argument "${argument}" (${usage})`);
    const flagValue = argv[index + 1];
    if (flagValue === undefined || flagValue.startsWith("--")) throw new Error(`--${flagName} needs a value`);
    values[flagName] = flagValue;
    index++;
  }
  return values;
}

function readPositiveInteger(flagValue: string | undefined, flagName: string, fallback: number): number {
  if (flagValue === undefined) return fallback;
  const parsedValue = Number(flagValue);
  if (!Number.isInteger(parsedValue) || parsedValue < 1) throw new Error(`--${flagName} must be a positive integer, got "${flagValue}"`);
  return parsedValue;
}

/**
 * Parse the eval's argv (without the node and script entries). The scenarios directory is `--scenarios-dir`, else the
 * suites directory of the brain checkout `--brain-dir` names (see `resolveBrainDir`).
 *
 * Output shape: `{ scenariosDir: "/abs/brain/eval/taste-check-eval/scenarios", disciplines: ["Email"], runs: 5, concurrency: 8, resultsDir: "/tmp/taste-check-eval" }`
 *
 * @throws On an unknown flag, a flag without a value, or a count that is not a positive integer.
 */
export function parseTasteEvalCliArgs(argv: readonly string[]): ITasteEvalCliArgs {
  const values = readFlagValues(argv, KNOWN_FLAGS, USAGE);
  const scenariosDir = values["scenarios-dir"] ?? join(resolveBrainDir(values["brain-dir"]), ...TASTE_EVAL_SCENARIOS_BRAIN_SUBPATH);
  return {
    scenariosDir: resolve(scenariosDir),
    disciplines: (values.discipline ?? "").split(",").map((discipline) => discipline.trim()).filter(Boolean),
    ...(values.scenario === undefined ? {} : { scenarioName: values.scenario }),
    runs: readPositiveInteger(values.runs, "runs", TASTE_EVAL_DEFAULT_RUNS),
    concurrency: readPositiveInteger(values.concurrency, "concurrency", TASTE_EVAL_DEFAULT_CONCURRENCY),
    resultsDir: resolve(values["results-dir"] ?? join(os.tmpdir(), "taste-check-eval")),
  };
}

/**
 * Parse a rep worker's argv: the suite file, the scenario and the rep's index.
 * @throws On a missing or unknown flag.
 */
export function parseTasteEvalRepArgs(argv: readonly string[]): ITasteEvalRepRequest {
  const values = readFlagValues(argv, new Set(["suite-file", "scenario", "rep"]), "usage: --suite-file <file> --scenario <name> --rep <n>");
  const suiteFilePath = values["suite-file"];
  const scenarioName = values.scenario;
  if (!suiteFilePath || !scenarioName) throw new Error("a rep needs --suite-file and --scenario");
  return { suiteFilePath: resolve(suiteFilePath), scenarioName: scenarioName, repIndex: readPositiveInteger(values.rep, "rep", 1) };
}
