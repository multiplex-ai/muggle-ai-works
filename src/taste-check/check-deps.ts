/**
 * The check's real machine dependencies.
 */

import { spawnSync } from "child_process";

import { readHomeCwdEntry } from "../../packages/mcps/src/shared/cwd-keyed-cache-home.js";
import { getDataDir } from "../../packages/mcps/src/shared/data-dir.js";
import { LAST_PROJECT_CACHE } from "../../packages/mcps/src/shared/last-project-constants.js";
import type { ILastProject } from "../../packages/mcps/src/shared/last-project-types.js";
import { resolveCaptureProjectId } from "../taste-capture/capture-project.js";
import { askSmallModel } from "../taste-capture/model-extraction.js";
import { resolveWatchPaths } from "../watch/paths.js";
import { isClaudeUsageAtLeast } from "../watch/usage-limit.js";
import { TASTE_CHECK_USAGE_DEFER_PERCENT } from "./constants.js";
import type { ITasteCheckDeps } from "./types.js";

/**
 * Dependencies reading the user's own taste, usage and working trees, and calling `claude`; an override replaces the
 * dependency it names, as an eval's sandbox home does.
 * @param overrides - Dependencies to use instead.
 * @returns The dependencies.
 */
export function createDefaultTasteCheckDeps(overrides: Partial<ITasteCheckDeps> = {}): ITasteCheckDeps {
  const watchPaths = resolveWatchPaths();
  const dataDir = overrides.dataDir ?? getDataDir();
  return {
    dataDir: dataDir,
    nowMs: Date.now,
    isUsageNearLimit: (nowMs) => isClaudeUsageAtLeast(watchPaths.claudeGlobalConfigFile, TASTE_CHECK_USAGE_DEFER_PERCENT, nowMs),
    askJudge: (query) => askSmallModel(query),
    // The home cache's reader carries no logger, so the bundled check stays on Node built-ins.
    resolveProjectId: (cwd) => resolveCaptureProjectId(cwd, (projectCwd) => readHomeCwdEntry<ILastProject>(LAST_PROJECT_CACHE, projectCwd, dataDir)),
    runCommand: (executable, args, options) => {
      const outcome = spawnSync(executable, args, { ...options, windowsHide: true });
      return { status: outcome.status, stdout: outcome.stdout ?? "", ...(outcome.error ? { error: outcome.error } : {}) };
    },
    ...overrides,
  };
}
