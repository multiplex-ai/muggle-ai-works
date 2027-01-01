import { homedir } from "os";
import { join } from "path";
import { getDataDir } from "../../packages/mcps/src/shared/data-dir.js";
import {
  CLAUDE_CREDENTIALS_FILE_NAME,
  CLAUDE_INSTALLED_PLUGINS_RELATIVE_PATH,
  CLAUDE_JOBS_DIR_NAME,
  CLAUDE_PROJECTS_DIR_NAME,
  CLAUDE_SESSION_REGISTRY_DIR_NAME,
  CLAUDE_SETTINGS_FILE_NAME,
  MUGGLE_INSTALL_LOG_FILE,
  PR_WATCH_SLOTS_RELATIVE_PATH,
  WATCH_DIR_NAME,
} from "./constants.js";
import { WATCH_QOS_DIR_NAME } from "../watch-qos/constants.js";
import {
  CLAUDE_CONFIG_DIR_ENV,
  CLAUDE_CONFIG_DIR_NAME,
  CLAUDE_GLOBAL_CONFIG_FILE_NAME,
  CODEX_HOME_DIR_NAME,
  CODEX_HOME_ENV,
} from "../service-isolation/constants.js";
import type { IsolationRootSources } from "../service-isolation/types.js";
import type { WatchPaths } from "./types.js";

/**
 * Where the watch reads and writes under one home, honouring the agents' own
 * home overrides (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`) so it sees the same files they do.
 */
export function watchPathsFor(sources: Pick<IsolationRootSources, "env" | "homeDir" | "muggleDataDir">): WatchPaths {
  const { env, homeDir, muggleDataDir } = sources;
  const claudeConfigDir = env[CLAUDE_CONFIG_DIR_ENV] || join(homeDir, CLAUDE_CONFIG_DIR_NAME);
  const codexHome = env[CODEX_HOME_ENV] || join(homeDir, CODEX_HOME_DIR_NAME);
  return {
    muggleDataDir: muggleDataDir,
    watchDir: join(muggleDataDir, WATCH_DIR_NAME),
    slotsDir: join(muggleDataDir, ...PR_WATCH_SLOTS_RELATIVE_PATH),
    claudeSessionRegistryDir: join(claudeConfigDir, CLAUDE_SESSION_REGISTRY_DIR_NAME),
    claudeProjectsDir: join(claudeConfigDir, CLAUDE_PROJECTS_DIR_NAME),
    claudeJobsDir: join(claudeConfigDir, CLAUDE_JOBS_DIR_NAME),
    claudeInstalledPluginsFile: join(claudeConfigDir, ...CLAUDE_INSTALLED_PLUGINS_RELATIVE_PATH),
    claudeGlobalConfigFile: join(env[CLAUDE_CONFIG_DIR_ENV] || homeDir, CLAUDE_GLOBAL_CONFIG_FILE_NAME),
    claudeSettingsFile: join(claudeConfigDir, CLAUDE_SETTINGS_FILE_NAME),
    claudeCredentialsFile: join(claudeConfigDir, CLAUDE_CREDENTIALS_FILE_NAME),
    codexSessionsDir: join(codexHome, "sessions"),
    muggleInstallLogFile: join(muggleDataDir, MUGGLE_INSTALL_LOG_FILE),
    watchQosDir: join(muggleDataDir, WATCH_QOS_DIR_NAME),
  };
}

/** Where the watch reads and writes on this machine: the user's home and Muggle data dir. */
export function resolveWatchPaths(env: NodeJS.ProcessEnv = process.env): WatchPaths {
  return watchPathsFor({ env: env, homeDir: homedir(), muggleDataDir: getDataDir() });
}
