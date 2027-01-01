import { spawn } from "child_process";
import * as fs from "fs/promises";
import * as path from "path";

import { getConfig } from "../../../../shared/config.js";
import { getLogger } from "../../../../shared/logger.js";
import { resolveLocalRunIdentityAsync } from "../../../../shared/local-run-identity.js";
import { resolveElectronBrowserVisibilityFromPreferences } from "../electron-browser-visibility.js";
import { ensureMcpTempDirAsync } from "../mcp-temp-dir.js";
import { resolveStudioLaunchAsync, readStudioCapabilitiesAsync } from "../studio-run-session.js";
import { StudioCapabilityEnum } from "../studio-run-session-types.js";
import {
  IOS_RUN_ID_FLAG,
  IOS_VIEWER_AUTH_FILE_PREFIX,
  IOS_VIEWER_BACKEND_URL_FLAG,
  IOS_VIEWER_PROJECT_ID_FLAG,
  IOS_VIEWER_RUN_MODE,
} from "./ios-run-view-constants.js";
import { IosRunViewOpenOutcomeEnum, type IIosRunViewOpenResult } from "./ios-run-view-types.js";

const logger = getLogger();

/**
 * Studio's command line for the iOS run view. The script and mutation slots stay empty: the view
 * drives nothing on this machine.
 *
 * @param params.authFilePath - The sign-in file Studio reads at start.
 * @param params.backendUrl - The backend origin the view reads the run from.
 * @param params.runId - The run to follow, or undefined to open on the start panel.
 * @param params.projectId - The project the start panel creates runs in, when known.
 * @returns The arguments after the executable.
 */
export function buildIosRunViewSpawnArgs(params: {
  authFilePath: string;
  backendUrl: string;
  runId: string | undefined;
  projectId: string | undefined;
}): string[] {
  // Each value rides inside its flag: Electron on Windows refuses to start when a URL-shaped argument is
  // followed by a switch.
  const spawnArgs = [IOS_VIEWER_RUN_MODE, "", "", params.authFilePath, `${IOS_VIEWER_BACKEND_URL_FLAG}=${params.backendUrl}`];
  if (params.runId) {
    spawnArgs.push(`${IOS_RUN_ID_FLAG}=${params.runId}`);
  }
  if (params.projectId) {
    spawnArgs.push(`${IOS_VIEWER_PROJECT_ID_FLAG}=${params.projectId}`);
  }
  return spawnArgs;
}

/**
 * Open Studio's iOS run view on a run, or on its start panel, under the same window preference web
 * runs honor. Studio starts detached and outlives the call; the run's verdict still comes from
 * polling the pool.
 *
 * @param params.runId - The run to follow, or undefined for the start panel.
 * @param params.projectId - The project the start panel creates runs in, when known.
 * @param params.requestedShowUi - The caller's showUi, or undefined when omitted.
 * @returns What happened.
 */
export async function openIosRunViewAsync(params: {
  runId: string | undefined;
  projectId: string | undefined;
  requestedShowUi: boolean | undefined;
}): Promise<IIosRunViewOpenResult> {
  const studioLaunch = await resolveStudioLaunchAsync();
  const electronAppPath = studioLaunch.electronAppPath;
  if (electronAppPath === null) {
    return { outcome: IosRunViewOpenOutcomeEnum.StudioMissing, electronAppPath: null };
  }
  const visibility = resolveElectronBrowserVisibilityFromPreferences({ requestedShowUi: params.requestedShowUi });
  if (!visibility.isBrowserShown) {
    return { outcome: IosRunViewOpenOutcomeEnum.HiddenByPreference, electronAppPath: electronAppPath };
  }
  const capabilities = await readStudioCapabilitiesAsync({
    executablePath: electronAppPath,
    platformName: process.platform,
  });
  if (!capabilities.includes(StudioCapabilityEnum.IosViewer)) {
    return { outcome: IosRunViewOpenOutcomeEnum.StudioTooOld, electronAppPath: electronAppPath };
  }

  const identity = await resolveLocalRunIdentityAsync();
  const tempDir = await ensureMcpTempDirAsync();
  const authFilePath = path.join(tempDir, `${IOS_VIEWER_AUTH_FILE_PREFIX}${params.runId ?? "start"}-${Date.now()}.json`);
  await fs.writeFile(
    authFilePath,
    JSON.stringify({ accessToken: identity.accessToken, email: identity.email, userId: identity.userId }, null, 2),
  );

  const spawnArgs = buildIosRunViewSpawnArgs({
    authFilePath: authFilePath,
    backendUrl: getConfig().e2e.promptServiceBaseUrl,
    runId: params.runId,
    projectId: params.projectId,
  });
  const studioEnv = { ...process.env };
  delete studioEnv.ELECTRON_RUN_AS_NODE;
  logger.info("Opening the Studio iOS run view", { runId: params.runId, electronAppPath: electronAppPath });
  const child = spawn(electronAppPath, spawnArgs, {
    cwd: path.dirname(electronAppPath),
    env: studioEnv,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
  return { outcome: IosRunViewOpenOutcomeEnum.Opened, electronAppPath: electronAppPath };
}
