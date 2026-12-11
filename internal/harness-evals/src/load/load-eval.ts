import { MUGGLE_SERVER_NAME } from "../../../../packages/mcps/src/shared/hosts/constants.js";
import { findHostEntry } from "../../../../packages/mcps/src/shared/hosts/host-catalog.js";
import { describeMissingHarnessCli, findHarnessDriver } from "../drivers/registry.js";
import { findListedServers } from "../install/config-servers.js";
import { prepareHarnessSession } from "../session/harness-session.js";
import type { IHarnessEvalRuntime } from "../session/types.js";
import { EvalOutcome } from "../types.js";
import { LOAD_STATUS_TIMEOUT_MS } from "./constants.js";
import type { ILoadEvalOptions, ILoadEvalResult } from "./types.js";

/** The tail of what a status command printed, enough to show why the server did not connect. */
function describeStatusOutput (statusOutput: string): string {
  const trimmedOutput = statusOutput.trim();
  return trimmedOutput === "" ? "printed nothing" : trimmedOutput.slice(-800);
}

/**
 * Prove a harness starts Works' server: in a throwaway home whose config registers the recording server (and whose
 * workspace the harness trusts, where it asks), the harness's status command must report the server connected.
 * No model call.
 */
export function runLoadEval (hostId: string, options: ILoadEvalOptions, runtime: IHarnessEvalRuntime): ILoadEvalResult {
  const catalogEntry = findHostEntry(hostId);
  const driver = findHarnessDriver(hostId);
  if (!catalogEntry || !driver) return { hostId: hostId, outcome: EvalOutcome.Skipped, detail: "no harness driver for this host" };
  const loadProbe = driver.load;
  if (!loadProbe || !catalogEntry.configFile) {
    return { hostId: hostId, outcome: EvalOutcome.Skipped, detail: "the driver declares no Load probe" };
  }

  const session = prepareHarnessSession(catalogEntry, driver, options, runtime);
  try {
    if (!runtime.isExecutableOnPath(loadProbe.executable, session.childEnvironment)) {
      return {
        hostId: hostId,
        outcome: options.isHarnessCliRequired ? EvalOutcome.Failed : EvalOutcome.Skipped,
        detail: describeMissingHarnessCli(driver, loadProbe.executable),
      };
    }
    const statusRun = runtime.runCommand({
      executable: loadProbe.executable,
      args: loadProbe.args,
      env: session.childEnvironment,
      timeoutMs: LOAD_STATUS_TIMEOUT_MS,
      cwd: session.workspaceDirectory,
    });
    const statusOutput = `${statusRun.stdout}\n${statusRun.stderr}`;
    const isConnected = findListedServers(statusOutput, [MUGGLE_SERVER_NAME], loadProbe.connectedServerPattern).length > 0;
    return {
      hostId: hostId,
      outcome: isConnected ? EvalOutcome.Passed : EvalOutcome.Failed,
      detail: isConnected ? `${MUGGLE_SERVER_NAME} connected` : `${MUGGLE_SERVER_NAME} not reported connected: ${describeStatusOutput(statusOutput)}`,
      statusRun: statusRun,
    };
  } finally {
    runtime.removeIsolatedHome(session.isolatedHome);
  }
}
