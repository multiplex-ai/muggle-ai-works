/**
 * One rep in its own process, with the machine's judge: prints the rep's result as one JSON line.
 *
 * Usage: node --import tsx internal/taste-check-eval/src/rep-worker.ts --suite-file <file> --scenario <name> --rep <n>
 */

import { parseTasteEvalRepArgs } from "./cli-args.js";
import { runTasteEvalRep } from "./rep.js";
import { loadTasteEvalSuiteFile } from "./scenario-loader.js";

try {
  const request = parseTasteEvalRepArgs(process.argv.slice(2));
  const loadedSuite = loadTasteEvalSuiteFile(request.suiteFilePath);
  const scenario = loadedSuite.suite.scenarios.find((candidate) => candidate.name === request.scenarioName);
  if (!scenario) throw new Error(`no scenario "${request.scenarioName}" in ${request.suiteFilePath}`);
  process.stdout.write(`${JSON.stringify(runTasteEvalRep(loadedSuite, scenario, request.repIndex))}\n`);
} catch (error) {
  console.error(`taste-check-eval rep: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}
