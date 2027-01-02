import { join } from "path";
import { watchPathsFor } from "../watch/paths.js";
import { HANDOFFS_DIR_NAME, MACHINE_SETTINGS_FILE_NAME, SESSION_HUB_DIR_NAME, SYNC_STATE_FILE_NAME } from "./constants.js";
import type { SessionHubPaths } from "./types.js";

/**
 * Where Session Hub reads the harness stores and keeps its own files under one home, honouring `CLAUDE_CONFIG_DIR` and
 * `CODEX_HOME` the way the harnesses do.
 */
export function sessionHubPathsFor(sources: { env: NodeJS.ProcessEnv; homeDir: string; muggleDataDir: string }): SessionHubPaths {
  const watchPaths = watchPathsFor(sources);
  const sessionHubDir = join(sources.muggleDataDir, SESSION_HUB_DIR_NAME);
  return {
    claudeProjectsDir: watchPaths.claudeProjectsDir,
    codexSessionsDir: watchPaths.codexSessionsDir,
    settingsFile: join(sessionHubDir, MACHINE_SETTINGS_FILE_NAME),
    syncStateFile: join(sessionHubDir, SYNC_STATE_FILE_NAME),
    handoffsDir: join(sessionHubDir, HANDOFFS_DIR_NAME),
  };
}
