import { homedir } from "os";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";
import { getDataDir } from "../../packages/mcps/src/shared/data-dir.js";
import {
  CLAUDE_CONFIG_DIR_ENV,
  CLAUDE_CONFIG_DIR_NAME,
  CLAUDE_GLOBAL_CONFIG_FILE_NAME,
  CODEX_HOME_DIR_NAME,
  CODEX_HOME_ENV,
} from "./constants.js";
import { IsolationRootPurpose, RootAccessMode, type IsolationRoot, type IsolationRootSources } from "./types.js";

// This module sits two levels below the package root in the source tree and one in the bundle.
function resolvePackageRootDir(): string {
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  return moduleDir.endsWith("dist") ? resolve(moduleDir, "..") : resolve(moduleDir, "..", "..");
}

/** The real sources: this process's environment, home, Muggle data dir and package root. */
export function defaultIsolationRootSources(): IsolationRootSources {
  return {
    env: process.env,
    homeDir: homedir(),
    muggleDataDir: getDataDir(),
    packageRootDir: resolvePackageRootDir(),
  };
}

/**
 * The one allowlist of what the standing service may touch: the Claude folder
 * and Claude's global config, the Codex folder and the Muggle data dir, read
 * and write; the package it runs from, read only. `CLAUDE_CONFIG_DIR` and
 * `CODEX_HOME` move the agents' folders, as the agents themselves honour them.
 *
 * Output shape: `[{ purpose: "claude-config", path: "C:\\Users\\me\\.claude", isFile: false, access: "read-write" }, …]`
 */
export function resolveIsolationRoots(sources: IsolationRootSources = defaultIsolationRootSources()): IsolationRoot[] {
  const claudeConfigOverride = sources.env[CLAUDE_CONFIG_DIR_ENV];
  const claudeConfigDir = claudeConfigOverride || join(sources.homeDir, CLAUDE_CONFIG_DIR_NAME);
  const claudeGlobalConfigFile = join(claudeConfigOverride || sources.homeDir, CLAUDE_GLOBAL_CONFIG_FILE_NAME);
  const codexHome = sources.env[CODEX_HOME_ENV] || join(sources.homeDir, CODEX_HOME_DIR_NAME);
  return [
    { purpose: IsolationRootPurpose.ClaudeConfig, path: resolve(claudeConfigDir), isFile: false, access: RootAccessMode.ReadWrite },
    { purpose: IsolationRootPurpose.ClaudeGlobalConfig, path: resolve(claudeGlobalConfigFile), isFile: true, access: RootAccessMode.ReadWrite },
    { purpose: IsolationRootPurpose.CodexHome, path: resolve(codexHome), isFile: false, access: RootAccessMode.ReadWrite },
    { purpose: IsolationRootPurpose.MuggleData, path: resolve(sources.muggleDataDir), isFile: false, access: RootAccessMode.ReadWrite },
    { purpose: IsolationRootPurpose.MugglePackage, path: resolve(sources.packageRootDir), isFile: false, access: RootAccessMode.ReadOnly },
  ];
}
