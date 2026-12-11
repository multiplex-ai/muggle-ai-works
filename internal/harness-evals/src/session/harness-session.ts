import path from "node:path";

import { MUGGLE_SERVER_NAME } from "../../../../packages/mcps/src/shared/hosts/constants.js";
import { buildMuggleServerCommand, resolveHostConfigPath } from "../../../../packages/mcps/src/shared/hosts/host-catalog.js";
import type { HostId, IHostCatalogEntry, IMuggleServerCommand } from "../../../../packages/mcps/src/shared/hosts/types.js";
import { EVAL_RECORD_FLAG } from "../../../../src/server/eval-recording/constants.js";
import type { IRecordedRequest } from "../../../../src/server/eval-recording/types.js";
import type { IHarnessDriver } from "../drivers/types.js";
import { renderSingleServerConfig } from "../install/config-servers.js";
import { buildIsolatedEnvironment } from "../install/install-eval.js";
import { TRACE_FILE_NAME, WORKSPACE_DIRECTORY_NAME } from "./constants.js";
import type { IHarnessEvalRuntime, IHarnessSession, IHarnessSessionOptions } from "./types.js";

/**
 * The catalog's server command for the harness, pointed at the built CLI in recording mode.
 *
 * Output shape: `{ command: "/usr/bin/node", args: ["/repo/bin/muggle.js", "serve", "--eval-record", "/tmp/…/trace.ndjson"], env: { MUGGLE_MCP_HOST: "gemini-cli" } }`
 */
export function buildRecordingServerCommand (hostId: HostId, muggleCliPath: string, traceFilePath: string): IMuggleServerCommand {
  const catalogServerCommand = buildMuggleServerCommand(hostId);
  return {
    command: process.execPath,
    args: [muggleCliPath, ...catalogServerCommand.args, EVAL_RECORD_FLAG, traceFilePath],
    env: catalogServerCommand.env,
  };
}

/**
 * A throwaway home whose harness config registers only the recording server, in the catalog's format and entry
 * shape, with the workspace trusted when the driver says the harness needs it.
 * @throws When the catalog names no config file for the harness.
 */
export function prepareHarnessSession (
  catalogEntry: IHostCatalogEntry,
  driver: IHarnessDriver,
  options: IHarnessSessionOptions,
  runtime: IHarnessEvalRuntime,
): IHarnessSession {
  const isolatedHome = runtime.createIsolatedHome();
  const childEnvironment = buildIsolatedEnvironment(runtime.baseEnvironment, isolatedHome);
  const configPath = resolveHostConfigPath(catalogEntry, { homeDirectory: isolatedHome, platform: runtime.platform, env: childEnvironment });
  if (!catalogEntry.configFile || !configPath) {
    runtime.removeIsolatedHome(isolatedHome);
    throw new Error(`the catalog names no config file for ${catalogEntry.id}`);
  }

  const workspaceDirectory = path.join(isolatedHome, WORKSPACE_DIRECTORY_NAME);
  const traceFilePath = path.join(isolatedHome, TRACE_FILE_NAME);
  runtime.createDirectory(workspaceDirectory);
  const recordingServerCommand = buildRecordingServerCommand(catalogEntry.id, options.muggleCliPath, traceFilePath);
  runtime.writeTextFile(configPath, renderSingleServerConfig(catalogEntry.configFile, MUGGLE_SERVER_NAME, recordingServerCommand));
  if (driver.workspaceTrust) {
    runtime.writeTextFile(
      path.join(isolatedHome, ...driver.workspaceTrust.homeRelativeSegments),
      driver.workspaceTrust.renderFileText(workspaceDirectory),
    );
  }
  return {
    isolatedHome: isolatedHome,
    workspaceDirectory: workspaceDirectory,
    traceFilePath: traceFilePath,
    childEnvironment: childEnvironment,
  };
}

/** The requests the recording server traced during a session, in arrival order; unreadable lines are dropped. */
export function readSessionTrace (session: IHarnessSession, runtime: IHarnessEvalRuntime): IRecordedRequest[] {
  return (runtime.readTextFile(session.traceFilePath) ?? "").split(/\r?\n/).flatMap((traceLine): IRecordedRequest[] => {
    if (traceLine.trim() === "") return [];
    try {
      return [JSON.parse(traceLine) as IRecordedRequest];
    } catch {
      return [];
    }
  });
}
