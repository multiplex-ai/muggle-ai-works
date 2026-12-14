import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";

import { resolveElectronAppPathOrNull } from "../../../shared/config.js";
import { getDataDir } from "../../../shared/data-dir.js";
import { resolveElectronAppResourcesDir } from "../../../shared/electron-app-executable.js";
import { getLogger } from "../../../shared/logger.js";
import {
  RUN_SESSION_DIR_ABANDON_MS,
  RUN_SESSION_DIR_REMOVE_MAX_RETRIES,
  RUN_SESSION_DIR_REMOVE_RETRY_DELAY_MS,
  RUN_SESSIONS_DIR_NAME,
  STUDIO_CAPABILITIES_FILE_NAME,
  STUDIO_RUN_SESSION_DIR_ENV_VAR,
} from "./studio-run-session-constants.js";
import { type IStudioLaunch, StudioCapabilityEnum } from "./studio-run-session-types.js";

/**
 * The capabilities a Studio executable lists in the `studio-capabilities.json` packaged with it.
 *
 * @param params.executablePath - The Studio executable a run spawns.
 * @param params.platformName - Platform as `os.platform()` reports it.
 * @returns The capabilities; none for a Studio built before the file existed, or one whose file cannot be read.
 */
export async function readStudioCapabilitiesAsync(params: {
  executablePath: string;
  platformName: string;
}): Promise<StudioCapabilityEnum[]> {
  try {
    const resourcesDir = resolveElectronAppResourcesDir({
      executablePath: params.executablePath,
      platformName: params.platformName,
    });
    const capabilitiesFile: unknown = JSON.parse(
      await fs.readFile(path.join(resourcesDir, STUDIO_CAPABILITIES_FILE_NAME), "utf-8"),
    );
    const listedCapabilities = (capabilitiesFile as { capabilities?: unknown }).capabilities;
    if (!Array.isArray(listedCapabilities)) return [];
    const knownCapabilities = Object.values(StudioCapabilityEnum) as string[];
    return listedCapabilities.filter((capability): capability is StudioCapabilityEnum =>
      knownCapabilities.includes(capability as string),
    );
  } catch (error) {
    getLogger().debug("No readable studio capabilities; the run executes alone", {
      executablePath: params.executablePath,
      error: String(error),
    });
    return [];
  }
}

/**
 * Resolve the Studio a run spawns and whether it can browse in a session folder of the run's own.
 *
 * @returns The launch; a missing executable reads as unsupported, so the run never joins others.
 */
export async function resolveStudioLaunchAsync(): Promise<IStudioLaunch> {
  const electronAppPath = resolveElectronAppPathOrNull();
  const capabilities = electronAppPath
    ? await readStudioCapabilitiesAsync({ executablePath: electronAppPath, platformName: os.platform() })
    : [];
  return {
    electronAppPath: electronAppPath,
    isRunSessionDirSupported: capabilities.includes(StudioCapabilityEnum.RunSessionDir),
  };
}

/**
 * The browser session folder of one run: `<dataDir>/run-sessions/<runId>`.
 *
 * @param runId - The run the folder belongs to.
 */
export function resolveStudioRunSessionDir(runId: string): string {
  return path.join(getDataDir(), RUN_SESSIONS_DIR_NAME, runId);
}

/**
 * The environment naming a run's session folder to its Studio.
 *
 * Output shape: `{ MUGGLE_STUDIO_RUN_SESSION_DIR: "/home/me/.muggle-ai/run-sessions/<runId>" }`
 *
 * @param runId - The run the folder belongs to.
 */
export function buildStudioRunSessionEnv(runId: string): Record<string, string> {
  return { [STUDIO_RUN_SESSION_DIR_ENV_VAR]: resolveStudioRunSessionDir(runId) };
}

/**
 * Remove a finished run's session folder. Retried while Studio's helper processes let go of its
 * files; a folder that still cannot go is logged and left to {@link removeAbandonedStudioRunSessionDirsAsync}.
 *
 * @param runId - The finished run.
 */
export async function removeStudioRunSessionDirAsync(runId: string): Promise<void> {
  try {
    await fs.rm(resolveStudioRunSessionDir(runId), {
      recursive: true,
      force: true,
      maxRetries: RUN_SESSION_DIR_REMOVE_MAX_RETRIES,
      retryDelay: RUN_SESSION_DIR_REMOVE_RETRY_DELAY_MS,
    });
  } catch (error) {
    getLogger().warn("Run session folder not removed", { runId: runId, error: String(error) });
  }
}

/**
 * Remove run session folders untouched for longer than any run lasts, left by a server that exited
 * before its run finished.
 *
 * @param params.nowMs - The current time; the clock unless a test passes another.
 */
export async function removeAbandonedStudioRunSessionDirsAsync(params: { nowMs?: number } = {}): Promise<void> {
  const nowMs = params.nowMs ?? Date.now();
  const runSessionsDir = path.join(getDataDir(), RUN_SESSIONS_DIR_NAME);
  const runSessionDirNames = await fs.readdir(runSessionsDir).catch(() => [] as string[]);
  await Promise.all(
    runSessionDirNames.map(async (runSessionDirName) => {
      const runSessionDir = path.join(runSessionsDir, runSessionDirName);
      const runSessionDirStat = await fs.stat(runSessionDir).catch(() => null);
      if (!runSessionDirStat || nowMs - runSessionDirStat.mtimeMs <= RUN_SESSION_DIR_ABANDON_MS) return;
      await fs.rm(runSessionDir, { recursive: true, force: true }).catch((error: unknown) => {
        getLogger().warn("Abandoned run session folder not removed", { runSessionDir: runSessionDir, error: String(error) });
      });
    }),
  );
}
