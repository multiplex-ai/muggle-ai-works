import { isDeepStrictEqual } from "node:util";

import type { HostConfigChange, IHostConfigResult } from "../../../../packages/mcps/src/shared/hosts/types.js";
import { InstallEvalOutcome } from "./types.js";
import type { ICommandRun, IInstallCheck, IServerReadBack } from "./types.js";

/** A run passes only when every check passed. */
export function judgeInstallChecks (checks: readonly IInstallCheck[]): InstallEvalOutcome {
  return checks.every((check) => check.isPassed) ? InstallEvalOutcome.Passed : InstallEvalOutcome.Failed;
}

function describeCommandFailure (commandRun: ICommandRun): string {
  const printedText = `${commandRun.stderr}${commandRun.stdout}`.trim().slice(0, 500);
  return `exit ${commandRun.exitCode ?? "killed"}${printedText ? `: ${printedText}` : ""}`;
}

/** Whether `muggle host install|uninstall --json` reported the expected change for the harness. */
export function checkHostCommandChange (
  description: string,
  commandRun: ICommandRun,
  hostId: string,
  expectedChange: HostConfigChange,
): IInstallCheck {
  let reportedChange: string | undefined;
  try {
    const hostResults = JSON.parse(commandRun.stdout) as IHostConfigResult[];
    reportedChange = hostResults.find((hostResult) => hostResult.hostId === hostId)?.change;
  } catch {
    return { description: description, isPassed: false, detail: `no JSON result (${describeCommandFailure(commandRun)})` };
  }
  return {
    description: description,
    isPassed: commandRun.exitCode === 0 && reportedChange === expectedChange,
    detail: `expected ${expectedChange}, got ${reportedChange ?? "no result"}${commandRun.exitCode === 0 ? "" : ` (${describeCommandFailure(commandRun)})`}`,
  };
}

/**
 * Whether the servers read back include every expected name and none of the forbidden ones. A failure read back
 * through the harness's CLI carries what that CLI printed, since the listing is the only evidence of why it disagreed.
 */
export function checkServerPresence (
  description: string,
  serverReadBack: IServerReadBack,
  expectedPresent: readonly string[],
  expectedAbsent: readonly string[],
): IInstallCheck {
  const listedServerNames = serverReadBack.serverNames;
  const listingEvidence = serverReadBack.listingRun ? ` (harness CLI ${describeCommandFailure(serverReadBack.listingRun)})` : "";
  if (!listedServerNames) return { description: description, isPassed: false, detail: `the config could not be read back${listingEvidence}` };
  const missingNames = expectedPresent.filter((serverName) => !listedServerNames.includes(serverName));
  const unexpectedNames = expectedAbsent.filter((serverName) => listedServerNames.includes(serverName));
  const problems = [
    ...(missingNames.length > 0 ? [`missing ${missingNames.join(", ")}`] : []),
    ...(unexpectedNames.length > 0 ? [`still lists ${unexpectedNames.join(", ")}`] : []),
  ];
  return {
    description: description,
    isPassed: problems.length === 0,
    detail: problems.length === 0 ? `sees ${listedServerNames.join(", ") || "no servers"}` : `${problems.join("; ")}${listingEvidence}`,
  };
}

/** Whether Works' entry read back from the file has exactly the shape the catalog asks for. */
export function checkEntryShape (description: string, writtenEntry: unknown, expectedEntry: unknown): IInstallCheck {
  const isPassed = isDeepStrictEqual(writtenEntry, expectedEntry);
  return {
    description: description,
    isPassed: isPassed,
    detail: isPassed ? undefined : `expected ${JSON.stringify(expectedEntry)}, got ${JSON.stringify(writtenEntry)}`,
  };
}

/** Whether a config's bytes survived a step unchanged. */
export function checkBytesUnchanged (description: string, textBefore: string | undefined, textAfter: string | undefined): IInstallCheck {
  const isPassed = textBefore !== undefined && textBefore === textAfter;
  return { description: description, isPassed: isPassed, detail: isPassed ? undefined : "the config file changed" };
}
