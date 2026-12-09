/**
 * Install eval entry point: prove each named harness accepts the config Works writes.
 *
 * Usage:
 *   tsx internal/harness-evals/src/install/run.ts (--hosts <id...> | --plan <plan.json>)
 *     [--report <report.json>] [--require-harness-cli]
 *
 * Needs a built CLI (`npm run build`). Exits non-zero when any harness fails.
 */

import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { DEFAULT_INSTALL_REPORT_PATH, INSTALL_RUN_USAGE, MUGGLE_CLI_RELATIVE_SEGMENTS } from "./constants.js";
import { runInstallEval } from "./install-eval.js";
import { createNodeInstallEvalRuntime } from "./node-runtime.js";
import { installHostsOfPlan, readEvalPlan } from "./plan-hosts.js";
import { renderInstallSummary } from "./report.js";
import { InstallEvalOutcome } from "./types.js";
import type { IInstallEvalReport, IInstallRunArgs } from "./types.js";

function parseInstallRunArgs (argv: readonly string[]): IInstallRunArgs {
  const parsedArgs: IInstallRunArgs = { hostIds: [], reportPath: DEFAULT_INSTALL_REPORT_PATH, isHarnessCliRequired: false };
  for (let argIndex = 0; argIndex < argv.length; argIndex += 1) {
    const flag = argv[argIndex];
    if (flag === "--hosts") {
      while (argv[argIndex + 1] !== undefined && !argv[argIndex + 1].startsWith("--")) parsedArgs.hostIds.push(argv[++argIndex]);
    } else if (flag === "--plan") {
      parsedArgs.planPath = argv[++argIndex];
    } else if (flag === "--report") {
      parsedArgs.reportPath = argv[++argIndex];
    } else if (flag === "--require-harness-cli") {
      parsedArgs.isHarnessCliRequired = true;
    } else {
      throw new Error(`Unknown argument "${flag}". ${INSTALL_RUN_USAGE}`);
    }
  }
  if (parsedArgs.hostIds.length === 0 && !parsedArgs.planPath) throw new Error(INSTALL_RUN_USAGE);
  return parsedArgs;
}

function main (): void {
  const installRunArgs = parseInstallRunArgs(process.argv.slice(2));
  const plan = installRunArgs.planPath ? readEvalPlan(installRunArgs.planPath) : undefined;
  const hostIds = plan ? installHostsOfPlan(plan) : installRunArgs.hostIds;
  if (hostIds.length === 0) {
    process.stdout.write(`No Install runs in the plan${plan?.scopedOutReason ? ` (${plan.scopedOutReason})` : ""}; nothing to do.\n`);
    return;
  }

  const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
  const options = {
    muggleCliPath: path.join(repositoryRoot, ...MUGGLE_CLI_RELATIVE_SEGMENTS),
    isHarnessCliRequired: installRunArgs.isHarnessCliRequired,
  };
  const runtime = createNodeInstallEvalRuntime();
  const results = hostIds.map((hostId) => {
    process.stdout.write(`Install eval: ${hostId}\n`);
    return runInstallEval(hostId, options, runtime);
  });

  const report: IInstallEvalReport = { generatedAt: new Date().toISOString(), results: results };
  writeFileSync(installRunArgs.reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf-8");
  process.stdout.write(`\n${renderInstallSummary(results)}\n\nReport: ${installRunArgs.reportPath}\n`);
  if (results.some((result) => result.outcome === InstallEvalOutcome.Failed)) process.exitCode = 1;
}

main();
