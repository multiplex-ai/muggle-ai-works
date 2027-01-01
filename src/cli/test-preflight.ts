/** `muggle test-preflight` CLI handler: says what a change needs tested, and where each test runs. */

import { statSync } from "node:fs";

import {
  runTestPreflight,
  TestLocationEnum,
  TestPreflightActionEnum,
  TestPreflightOutcomeEnum,
  type ITestPreflightResult,
} from "../../packages/mcps/src/shared/test-preflight/index.js";
import type { ITestPreflightFlags } from "./test-preflight-types.js";

function renderTestPreflightSummary(result: ITestPreflightResult): string {
  return result.outcome === TestPreflightOutcomeEnum.Decided
    ? [result.targetDetection.reason, ...result.decisions.map((decision) => decision.reason)].join("\n")
    : result.reason;
}

function isBlocked(result: ITestPreflightResult): boolean {
  return (
    result.outcome === TestPreflightOutcomeEnum.Stopped ||
    (result.decisions.length > 0 &&
      result.decisions.every(({ action }) =>
        [TestPreflightActionEnum.Refuse, TestPreflightActionEnum.Stop].includes(action),
      ))
  );
}

/** Exits 1 when no target can go ahead, so a script can gate on it; a question for the user exits 0. */
export async function testPreflightCommand(changedFiles: string[], flags: ITestPreflightFlags): Promise<void> {
  const locationChoice = Object.values(TestLocationEnum).find((location) => location === flags.location);
  if (flags.location !== undefined && locationChoice === undefined) {
    const locations = Object.values(TestLocationEnum).join(", ");
    process.stderr.write(`Unknown location "${flags.location}". Use one of: ${locations}.\n`);
    process.exitCode = 1;
    return;
  }
  const repositoryRoot = flags.cwd ?? process.cwd();
  if (!statSync(repositoryRoot, { throwIfNoEntry: false })?.isDirectory()) {
    process.stderr.write(`No such folder: ${repositoryRoot}\n`);
    process.exitCode = 1;
    return;
  }
  const result = await runTestPreflight({
    repositoryRoot: repositoryRoot,
    changedFiles: changedFiles,
    namedTarget: flags.target,
    locationChoice: locationChoice,
    isUnattended: flags.unattended,
  });
  process.stdout.write(`${flags.json ? JSON.stringify(result, null, 2) : renderTestPreflightSummary(result)}\n`);
  if (isBlocked(result)) {
    process.exitCode = 1;
  }
}
