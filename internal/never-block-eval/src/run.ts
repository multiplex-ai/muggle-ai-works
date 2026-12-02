/**
 * CLI entrypoint for the never-block eval's deterministic tier: replays every
 * case in muggle-ai-brain/eval/never-block-eval/deterministic/ through the
 * shipped watch scripts against a stub GitHub, prints a PASS/FAIL table, and
 * exits non-zero when any case fails.
 *
 * Usage:
 *   tsx internal/never-block-eval/src/run.ts --brain-dir <dir> [--case <id>]
 *
 * Per case, a fresh slot gets the case's `last_seen.json` entry and its PR; the
 * arm step runs with `--no-exec` (its output is the drain); the case's
 * `watermark` keys are laid over the watermark the arm seeded; the loop makes
 * one poll (its output holds the wake). Needs bash and jq on PATH.
 */

import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { judgeCase, runDeterministicCase } from "./caseRunner.js";
import { loadDeterministicCases } from "./caseLoader.js";
import { parseNeverBlockCliArgs } from "./cli-args.js";
import { WATCH_SCRIPTS_PATH_SEGMENTS } from "./constants.js";
import { formatVerdictTable } from "./report.js";

const worksRoot = fileURLToPath(new URL("../../../", import.meta.url));

function main(): number {
  const cliArgs = parseNeverBlockCliArgs(process.argv.slice(2));
  const cases = loadDeterministicCases(cliArgs.brainDir, cliArgs.caseId);
  const scriptsDir = join(worksRoot, ...WATCH_SCRIPTS_PATH_SEGMENTS);
  const verdicts = cases.map((deterministicCase) => judgeCase(deterministicCase, runDeterministicCase(deterministicCase, scriptsDir)));
  console.log(formatVerdictTable(verdicts));
  return verdicts.every((verdict) => verdict.isPassed) ? 0 : 1;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(`never-block-eval: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}
