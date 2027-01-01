import { existsSync } from "fs";
import { basename } from "path";
import {
  CHILD_ENV_PASSTHROUGH_KEYS,
  CHILD_ENV_PASSTHROUGH_PREFIXES,
  EXECUTABLE_SUFFIX_PATTERN,
  SERVICE_EXECUTABLE_ALLOWLIST,
} from "./constants.js";

/** A program's name as the allowlist compares it: its base name, lower-cased, without a Windows suffix. */
export function normalizedExecutableName(executable: string): string {
  return basename(executable.replace(/\\/g, "/")).toLowerCase().replace(EXECUTABLE_SUFFIX_PATTERN, "");
}

/** Whether the standing service may start `executable`, by name or by a full path to one of the allowed programs. */
export function isExecutableAllowed(executable: string, allowlist: readonly string[] = SERVICE_EXECUTABLE_ALLOWLIST): boolean {
  const name = normalizedExecutableName(executable);
  return allowlist.some((allowed) => normalizedExecutableName(allowed) === name);
}

function isPassedThrough(key: string): boolean {
  return CHILD_ENV_PASSTHROUGH_KEYS.includes(key) || CHILD_ENV_PASSTHROUGH_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/**
 * The environment a child of the standing service gets: the search path, the
 * home and temp locations, the agents' and code host's own configuration
 * variables and Muggle's switches. Cloud credentials, SSH agents and every
 * other variable of the scheduler's environment are dropped.
 *
 * Output shape: `{ PATH: "…", USERPROFILE: "C:\\Users\\me", CLAUDE_CONFIG_DIR: "…" }`
 */
export function scrubChildEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const scrubbed: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined && isPassedThrough(key)) scrubbed[key] = value;
  }
  return scrubbed;
}

/**
 * Whether an allowed program sits at `candidatePath`. Locating a program is the
 * program guard's own business, so this stats only paths that name an allowed
 * program and answers false for any other path without touching it.
 */
export function isAllowedExecutablePresent(candidatePath: string): boolean {
  return isExecutableAllowed(candidatePath) && existsSync(candidatePath);
}

/**
 * Whether a session's recorded working folder still exists. A session is
 * resumed from its own folder, so the service needs to know it is there; this
 * answers existence only and never lists or reads the folder.
 */
export function isSessionWorkingFolderPresent(folderPath: string): boolean {
  return existsSync(folderPath);
}
