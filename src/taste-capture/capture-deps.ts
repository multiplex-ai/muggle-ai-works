/**
 * The capture step's real machine dependencies.
 */

import { getDataDir } from "../../packages/mcps/src/shared/data-dir.js";
import { readLastProject } from "../../packages/mcps/src/shared/last-project.js";
import { resolvePreferences } from "../../packages/mcps/src/shared/preferences-service.js";
import { PreferenceKey } from "../../packages/mcps/src/shared/preferences-types.js";
import { resolveWatchPaths } from "../watch/paths.js";
import { isClaudeUsageAtLeast } from "../watch/usage-limit.js";
import { resolveCaptureProjectId } from "./capture-project.js";
import { CAPTURE_USAGE_DEFER_PERCENT } from "./constants.js";
import { extractChoicesWithClaude } from "./model-extraction.js";
import type { CaptureDeps } from "./types.js";

/** Dependencies reading the user's own preferences, transcripts and usage, and calling `claude`. */
export function createDefaultCaptureDeps(): CaptureDeps {
  const watchPaths = resolveWatchPaths();
  return {
    dataDir: getDataDir(),
    claudeProjectsDir: watchPaths.claudeProjectsDir,
    readCapturePreference: () => resolvePreferences()[PreferenceKey.TasteChatCapture],
    isUsageNearLimit: (nowMs) => isClaudeUsageAtLeast(watchPaths.claudeGlobalConfigFile, CAPTURE_USAGE_DEFER_PERCENT, nowMs),
    extractChoices: (request) => extractChoicesWithClaude(request),
    resolveProjectId: (cwd) => resolveCaptureProjectId(cwd, readLastProject),
    nowMs: Date.now,
  };
}
