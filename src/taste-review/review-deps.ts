/**
 * The collection step's real machine dependencies: chat capture's, plus the review preference, the model's
 * judgement and the command runner.
 */

import { resolvePreferences } from "../../packages/mcps/src/shared/preferences-service.js";
import { PreferenceKey } from "../../packages/mcps/src/shared/preferences-types.js";
import { createDefaultCaptureDeps } from "../taste-capture/capture-deps.js";
import { defaultCommandRunner } from "../watch/command-runner.js";
import { judgeCommentsWithClaude } from "./comment-judgement.js";
import type { ReviewDeps } from "./types.js";

/** Dependencies reading the user's own preferences, transcripts and usage, and calling `claude`, `git`, `gh` and `glab`. */
export function createDefaultReviewDeps(): ReviewDeps {
  const captureDeps = createDefaultCaptureDeps();
  return {
    dataDir: captureDeps.dataDir,
    claudeProjectsDir: captureDeps.claudeProjectsDir,
    readCollectionPreference: () => resolvePreferences()[PreferenceKey.TasteReviewCollection],
    readChatCapturePreference: captureDeps.readCapturePreference,
    isUsageNearLimit: captureDeps.isUsageNearLimit,
    judgeComments: (request) => judgeCommentsWithClaude(request),
    resolveProjectId: captureDeps.resolveProjectId,
    runCommand: defaultCommandRunner,
    nowMs: captureDeps.nowMs,
  };
}
