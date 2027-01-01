import { readFileSync } from 'fs';
import { homedir } from 'os';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

// src/pr-watch/cli.ts

// src/pr-watch/constants.ts
var MAX_REBASE_ATTEMPTS_PER_KEY = 2;
var MAX_CI_FIX_ATTEMPTS_PER_HEAD = 3;
var REBASE_KEY_SEPARATOR = "..";
var USER_PREFERENCES_PATH_SEGMENTS = [".muggle-ai", "preferences.json"];
var PREFERENCE_DEFAULTS_PATH_SEGMENTS = ["config", "preference-defaults.json"];
var AUTO_REBASE_PREFERENCE_KEY = "autoRebase";
var MAX_CATCH_UP_REBASES_PREFERENCE_KEY = "maxCatchUpRebases";
var WATCHER_LIFETIME_PREFERENCE_KEY = "watcherLifetime";
var WATCHER_LIFETIME_SECONDS = { "1d": 86400, "7d": 604800, never: 0 };
var UNBOUNDED_PREFERENCE_VALUE = "never";
var POSITIVE_INTEGER = /^[1-9]\d*$/;
var LINE_BREAK = /[\r\n]/;
var OPEN_DECISION_STATE = "open";
var SETTLED_DECISION_STATES = ["answered", "defaulted"];
var OTHER_DECISION_CHOICE = "other";
var WATERMARK_SAFE_DECISION_ID = /^[A-Za-z0-9._-]+$/;
var DECISION_COMMENT_SEPARATOR = ":";
var WATERMARK_SAFE_DOCUMENT_PATH = /^[^,"\r\n]+$/;
var PR_KEY_FLAG = "pr-key";
var HEAD_FLAG = "head";
var REBASE_KEY_FLAG = "rebase-key";
var REBASE_DUE_FLAG = "rebase-due";
var CI_FLAG = "ci";
var BODY_REVIEWS_FLAG = "body-reviews";
var CONVERSATION_COMMENTS_FLAG = "conversation-comments";
var UNANSWERED_THREADS_FLAG = "unanswered-threads";
var STATE_LIST_SEPARATOR = ",";
var THREAD_COMMENT_REVIEW_SEPARATOR = ":";
var REBASE_DUE_YES = "yes";
var USAGE_EXIT_CODE = 2;
var PR_WATCH_VERDICT_USAGE = "usage: pr-watch-verdict.mjs arm-floors --pr-key <owner/repo#n> --head <sha> --rebase-key <head..base-tip> [--body-reviews <ids>] [--conversation-comments <ids>] [--unanswered-threads <comment:review,...>] < last_seen.json\n       pr-watch-verdict.mjs tick --pr-key <owner/repo#n> --head <sha> --rebase-key <head..base-tip> --rebase-due <yes|no> --ci <red|pending|green> < last_seen.json\n       pr-watch-verdict.mjs forward-hold --pr-key <owner/repo#n> < last_seen.json\n       pr-watch-verdict.mjs post-merge-watch --pr-key <owner/repo#n> < last_seen.json";

// src/pr-watch/attempts.ts
function recordedCount(counts, key) {
  const recorded = counts?.[key];
  return typeof recorded === "number" && Number.isFinite(recorded) ? recorded : 0;
}
function rebaseAttemptsFor(lastSeenEntry, rebaseKey) {
  return recordedCount(lastSeenEntry.conflict_resolve_attempts, rebaseKey);
}
function ciFixAttemptsFor(lastSeenEntry, headSha) {
  return recordedCount(lastSeenEntry.ci_fix_attempts, headSha);
}
function isRebaseKeyAttempted(lastSeenEntry, rebaseKey) {
  return rebaseAttemptsFor(lastSeenEntry, rebaseKey) >= 1;
}
function isCiHeadAttempted(lastSeenEntry, headSha) {
  return ciFixAttemptsFor(lastSeenEntry, headSha) >= 1;
}
function isRebaseKeyEscalated(lastSeenEntry, rebaseKey) {
  return rebaseKey.includes(REBASE_KEY_SEPARATOR) && (lastSeenEntry.conflict_escalated_keys ?? []).includes(rebaseKey) && isRebaseKeyAttempted(lastSeenEntry, rebaseKey);
}
function isCiHeadEscalated(lastSeenEntry, headSha) {
  return (lastSeenEntry.ci_escalated_shas ?? []).includes(headSha) && isCiHeadAttempted(lastSeenEntry, headSha);
}
function isCiHeadBudgetSpent(lastSeenEntry, headSha) {
  return ciFixAttemptsFor(lastSeenEntry, headSha) >= MAX_CI_FIX_ATTEMPTS_PER_HEAD;
}
function isCiHeadSettled(lastSeenEntry, headSha, nowEpochSeconds) {
  if (isCiRepairWaitElapsed(lastSeenEntry, headSha, nowEpochSeconds)) return false;
  return isCiHeadEscalated(lastSeenEntry, headSha) || isCiHeadBudgetSpent(lastSeenEntry, headSha);
}
function ciRepairWaitRetryAt(lastSeenEntry, headSha) {
  const repairWait = lastSeenEntry.ci_wait;
  if (headSha === "" || repairWait?.head_sha !== headSha || typeof repairWait.retry_at !== "string") return void 0;
  const retryAtMilliseconds = Date.parse(repairWait.retry_at);
  return Number.isFinite(retryAtMilliseconds) ? Math.floor(retryAtMilliseconds / 1e3) : void 0;
}
function isCiRepairWaitElapsed(lastSeenEntry, headSha, nowEpochSeconds) {
  const retryAt = ciRepairWaitRetryAt(lastSeenEntry, headSha);
  return retryAt !== void 0 && nowEpochSeconds >= retryAt;
}
function isRebaseBudgetExhausted(lastSeenEntry, maxCatchUpRebases) {
  const catchUpRebases = lastSeenEntry.catch_up_rebases;
  return maxCatchUpRebases !== null && typeof catchUpRebases === "number" && catchUpRebases >= maxCatchUpRebases;
}
function hasEscalatedReviewFeedback(lastSeenEntry) {
  return [lastSeenEntry.escalated_review_ids, lastSeenEntry.escalated_conversation_comment_ids].some(
    (escalatedIds) => Array.isArray(escalatedIds) && escalatedIds.length > 0
  );
}

// src/pr-watch/forwardHold.ts
function isForwardStagesInFlight(lastSeenEntry) {
  return lastSeenEntry.forward_stages_in_flight === true;
}

// src/pr-watch/openDecisions.ts
function openDecisionRecords(lastSeenEntry) {
  const decisions = lastSeenEntry.decisions;
  if (typeof decisions !== "object" || decisions === null || Array.isArray(decisions)) return [];
  return Object.entries(decisions).filter(
    (entry) => typeof entry[1] === "object" && entry[1] !== null && entry[1].state === OPEN_DECISION_STATE && WATERMARK_SAFE_DECISION_ID.test(entry[0])
  ).sort(([leftId], [rightId]) => leftId.localeCompare(rightId));
}
function resolveOpenDecisions(lastSeenEntry) {
  const openDecisions = [];
  for (const [decisionId, decision] of openDecisionRecords(lastSeenEntry)) {
    if ((decision.channel ?? "pr" /* PullRequest */) !== "pr" /* PullRequest */) continue;
    const commentId = decision.commentId;
    if (typeof commentId !== "number" || !Number.isSafeInteger(commentId) || commentId <= 0) continue;
    openDecisions.push({ decisionId, commentId });
  }
  return openDecisions;
}
function resolveOpenDocumentDecisions(lastSeenEntry) {
  const openDocumentDecisions = [];
  for (const [decisionId, decision] of openDecisionRecords(lastSeenEntry)) {
    if (decision.channel !== "spec" /* SpecDocument */) continue;
    const documentPath = decision.documentPath;
    if (typeof documentPath !== "string" || !WATERMARK_SAFE_DOCUMENT_PATH.test(documentPath)) continue;
    openDocumentDecisions.push({ decisionId, documentPath });
  }
  return openDocumentDecisions;
}
function formatOpenDecisions(openDecisions) {
  return openDecisions.map((decision) => `${decision.decisionId}${DECISION_COMMENT_SEPARATOR}${decision.commentId}`).join(STATE_LIST_SEPARATOR);
}
function formatOpenDocumentDecisions(openDocumentDecisions) {
  return openDocumentDecisions.map((decision) => `${decision.decisionId}${DECISION_COMMENT_SEPARATOR}${decision.documentPath}`).join(STATE_LIST_SEPARATOR);
}

// src/pr-watch/unhandledFeedback.ts
function parseFeedbackId(text) {
  const parsed = Number(text.trim());
  return text.trim() !== "" && Number.isSafeInteger(parsed) && parsed > 0 ? parsed : void 0;
}
function parseFeedbackIdList(listText) {
  return listText.split(STATE_LIST_SEPARATOR).map(parseFeedbackId).filter((feedbackId) => feedbackId !== void 0);
}
function parseUnansweredThreadComments(listText) {
  const threadComments = [];
  for (const entry of listText.split(STATE_LIST_SEPARATOR)) {
    const [commentText = "", reviewText = ""] = entry.split(THREAD_COMMENT_REVIEW_SEPARATOR);
    const commentId = parseFeedbackId(commentText);
    if (commentId === void 0) continue;
    threadComments.push({ commentId, owningReviewId: parseFeedbackId(reviewText) });
  }
  return threadComments;
}
function handledWatermark(recorded) {
  return typeof recorded === "number" && Number.isFinite(recorded) ? recorded : void 0;
}
function floorCeilingBelow(feedbackIds) {
  return feedbackIds.length > 0 ? Math.min(...feedbackIds) - 1 : void 0;
}
var ascendingUnique = (feedbackIds) => [...new Set(feedbackIds)].sort((left, right) => left - right);
function resolveUnhandledFeedback(lastSeenEntry, observation) {
  const escalatedReviewIds = new Set(lastSeenEntry.escalated_review_ids ?? []);
  const escalatedConversationIds = new Set(lastSeenEntry.escalated_conversation_comment_ids ?? []);
  const handledBodyReviewId = handledWatermark(lastSeenEntry.lastBodyReviewId);
  const handledConversationId = handledWatermark(lastSeenEntry.lastConversationCommentId);
  const unhandledBodyReviewIds = handledBodyReviewId === void 0 ? [] : observation.bodyOnlyReviewIds.filter(
    (reviewId) => reviewId > handledBodyReviewId && !escalatedReviewIds.has(reviewId)
  );
  const unansweredThreadComments = observation.unansweredThreadComments.filter(
    (threadComment) => threadComment.owningReviewId === void 0 || !escalatedReviewIds.has(threadComment.owningReviewId)
  );
  const unhandledConversationIds = handledConversationId === void 0 ? [] : observation.conversationCommentIds.filter(
    (commentId) => commentId > handledConversationId && !escalatedConversationIds.has(commentId)
  );
  const threadOwningReviewIds = unansweredThreadComments.map((threadComment) => threadComment.owningReviewId).filter((reviewId) => reviewId !== void 0);
  return {
    reviewIds: ascendingUnique([...unhandledBodyReviewIds, ...threadOwningReviewIds]),
    conversationCommentIds: ascendingUnique(unhandledConversationIds),
    reviewFloorCeiling: floorCeilingBelow(unhandledBodyReviewIds),
    commentFloorCeiling: floorCeilingBelow(unansweredThreadComments.map((threadComment) => threadComment.commentId)),
    conversationFloorCeiling: floorCeilingBelow(unhandledConversationIds)
  };
}

// src/pr-watch/armFloors.ts
function resolveArmFloorEvidence(lastSeenEntry, headSha, rebaseKey, maxCatchUpRebases, feedbackObservation, nowEpochSeconds = Math.floor(Date.now() / 1e3)) {
  const blockedCiDigest = lastSeenEntry.blocked?.fingerprint?.ci_digest;
  const ciRetryAt = ciRepairWaitRetryAt(lastSeenEntry, headSha);
  return {
    isRebaseKeyAttempted: rebaseKey !== "" && isRebaseKeyAttempted(lastSeenEntry, rebaseKey),
    isCiHeadSettled: headSha !== "" && isCiHeadSettled(lastSeenEntry, headSha, nowEpochSeconds),
    isRebaseBudgetExhausted: isRebaseBudgetExhausted(lastSeenEntry, maxCatchUpRebases),
    blockedCiDigest: typeof blockedCiDigest === "string" && !LINE_BREAK.test(blockedCiDigest) ? blockedCiDigest : "",
    ciRetryAt: ciRetryAt === void 0 ? "" : String(ciRetryAt),
    unhandledFeedback: resolveUnhandledFeedback(lastSeenEntry, feedbackObservation),
    isForwardHold: isForwardStagesInFlight(lastSeenEntry),
    openDecisions: resolveOpenDecisions(lastSeenEntry),
    openDocumentDecisions: resolveOpenDocumentDecisions(lastSeenEntry)
  };
}
function readJsonRecord(filePath) {
  try {
    return asRecord(JSON.parse(readFileSync(filePath, "utf-8")));
  } catch {
    return {};
  }
}
function asRecord(candidate) {
  return candidate !== null && typeof candidate === "object" && !Array.isArray(candidate) ? candidate : {};
}
function lastSeenEntryFor(lastSeenJson, prKey) {
  try {
    return asRecord(asRecord(JSON.parse(lastSeenJson))[prKey]);
  } catch {
    return {};
  }
}

// src/pr-watch/types.ts
var CiRollupBucket = /* @__PURE__ */ ((CiRollupBucket2) => {
  CiRollupBucket2["Red"] = "red";
  CiRollupBucket2["Pending"] = "pending";
  CiRollupBucket2["Green"] = "green";
  return CiRollupBucket2;
})(CiRollupBucket || {});

// src/pr-watch/buildDecisionWatch.ts
function isWatchExpired(expiresAt, nowEpochSeconds) {
  if (expiresAt === null) return false;
  const expiresAtMs = typeof expiresAt === "string" ? Date.parse(expiresAt) : Number.NaN;
  return Number.isNaN(expiresAtMs) || nowEpochSeconds * 1e3 >= expiresAtMs;
}
function resolvePostMergeWatch(lastSeenEntry, nowEpochSeconds) {
  const watch = asRecord(lastSeenEntry.build_decision_watch);
  const listedDecisionIds = Array.isArray(watch.decisions) ? watch.decisions : [];
  const decisionIds = listedDecisionIds.filter(
    (decisionId) => typeof decisionId === "string" && WATERMARK_SAFE_DECISION_ID.test(decisionId)
  );
  if (decisionIds.length === 0) return { state: "none" /* None */ };
  const decisions = asRecord(lastSeenEntry.decisions);
  for (const decisionId of decisionIds) {
    const decision = asRecord(decisions[decisionId]);
    if (typeof decision.state !== "string" || !SETTLED_DECISION_STATES.includes(decision.state)) continue;
    const choice = typeof decision.choice === "number" ? String(decision.choice) : OTHER_DECISION_CHOICE;
    return { state: "settle" /* Settle */, decisionId, choice };
  }
  if (isWatchExpired(watch.expires_at, nowEpochSeconds)) return { state: "expired" /* Expired */ };
  return { state: "polling" /* Polling */ };
}

// src/pr-watch/tickVerdict.ts
function resolveWatchTickVerdict(lastSeenEntry, observation, preferences) {
  const { headSha, rebaseKey } = observation;
  if (isForwardStagesInFlight(lastSeenEntry)) return "hold-forward-stages" /* HoldForwardStages */;
  if (observation.isRebaseDue) {
    if (isRebaseBudgetExhausted(lastSeenEntry, preferences.maxCatchUpRebases)) {
      return "block-rebase-budget-exhausted" /* BlockRebaseBudgetExhausted */;
    }
    const isRebaseKeyBudgetLeft = rebaseAttemptsFor(lastSeenEntry, rebaseKey) < MAX_REBASE_ATTEMPTS_PER_KEY;
    if (isRebaseKeyBudgetLeft && !isRebaseKeyEscalated(lastSeenEntry, rebaseKey)) return "dispatch-rebase" /* DispatchRebase */;
  }
  if (observation.ciBucket === "red" /* Red */) {
    if (isCiRepairWaitElapsed(lastSeenEntry, headSha, observation.nowEpochSeconds)) return "dispatch-fix-ci" /* DispatchFixCi */;
    const isCiHeadBudgetLeft = ciFixAttemptsFor(lastSeenEntry, headSha) < MAX_CI_FIX_ATTEMPTS_PER_HEAD;
    if (isCiHeadBudgetLeft && !isCiHeadEscalated(lastSeenEntry, headSha)) return "dispatch-fix-ci" /* DispatchFixCi */;
  }
  if (isRebaseKeyEscalated(lastSeenEntry, rebaseKey)) return "block-conflict-escalated" /* BlockConflictEscalated */;
  const isRedHeadOutOfAttempts = observation.ciBucket === "red" /* Red */ && isCiHeadBudgetSpent(lastSeenEntry, headSha);
  if (isCiHeadEscalated(lastSeenEntry, headSha) || isRedHeadOutOfAttempts) return "block-ci-escalated" /* BlockCiEscalated */;
  if (hasEscalatedReviewFeedback(lastSeenEntry)) return "block-reviews-escalated" /* BlockReviewsEscalated */;
  return "idle" /* Idle */;
}

// src/pr-watch/verdictCommand.ts
function parseVerdictArguments(flagTokens) {
  const parsed = {};
  for (let index = 0; index < flagTokens.length; index += 1) {
    const token = flagTokens[index];
    if (!token.startsWith("--")) continue;
    const next = flagTokens[index + 1];
    const hasValue = next !== void 0 && !next.startsWith("--");
    parsed[token.slice(2)] = hasValue ? next : "";
    if (hasValue) index += 1;
  }
  return parsed;
}
var usageFailure = (problem) => ({
  stdout: "",
  stderr: `pr-watch-verdict: ${problem}
${PR_WATCH_VERDICT_USAGE}
`,
  exitCode: USAGE_EXIT_CODE
});
function runPrWatchVerdictCommand(commandLine, lastSeenJson, resolvePreferences, nowEpochSeconds = Math.floor(Date.now() / 1e3)) {
  const [subcommand, ...flagTokens] = commandLine;
  const flags = parseVerdictArguments(flagTokens);
  const prKey = flags[PR_KEY_FLAG];
  if (!prKey) return usageFailure(`--${PR_KEY_FLAG} is required`);
  const lastSeenEntry = lastSeenEntryFor(lastSeenJson, prKey);
  const headSha = flags[HEAD_FLAG] ?? "";
  const rebaseKey = flags[REBASE_KEY_FLAG] ?? "";
  if (subcommand === "arm-floors" /* ArmFloors */) {
    const evidence = resolveArmFloorEvidence(lastSeenEntry, headSha, rebaseKey, resolvePreferences().maxCatchUpRebases, {
      bodyOnlyReviewIds: parseFeedbackIdList(flags[BODY_REVIEWS_FLAG] ?? ""),
      conversationCommentIds: parseFeedbackIdList(flags[CONVERSATION_COMMENTS_FLAG] ?? ""),
      unansweredThreadComments: parseUnansweredThreadComments(flags[UNANSWERED_THREADS_FLAG] ?? "")
    }, nowEpochSeconds);
    const { unhandledFeedback } = evidence;
    return {
      stdout: `REBASE_ATTEMPTED=${evidence.isRebaseKeyAttempted ? 1 : 0}
CI_SETTLED=${evidence.isCiHeadSettled ? 1 : 0}
BLOCKED_CIDIGEST=${evidence.blockedCiDigest}
CI_RETRY_AT=${evidence.ciRetryAt}
REBASE_BUDGET_EXHAUSTED=${evidence.isRebaseBudgetExhausted ? 1 : 0}
UNHANDLED_REVIEW_IDS=${unhandledFeedback.reviewIds.join(" ")}
UNHANDLED_CONVERSATION_IDS=${unhandledFeedback.conversationCommentIds.join(" ")}
REVIEW_FLOOR_CEILING=${unhandledFeedback.reviewFloorCeiling ?? ""}
COMMENT_FLOOR_CEILING=${unhandledFeedback.commentFloorCeiling ?? ""}
CONVERSATION_FLOOR_CEILING=${unhandledFeedback.conversationFloorCeiling ?? ""}
FORWARD_HOLD=${evidence.isForwardHold ? 1 : 0}
OPEN_DECISIONS=${formatOpenDecisions(evidence.openDecisions)}
OPEN_DOC_DECISIONS=${formatOpenDocumentDecisions(evidence.openDocumentDecisions)}
`,
      stderr: "",
      exitCode: 0
    };
  }
  if (subcommand === "tick" /* Tick */) {
    const ciBucket = Object.values(CiRollupBucket).find((bucket) => bucket === flags[CI_FLAG]);
    if (!ciBucket) return usageFailure(`--${CI_FLAG} must be one of ${Object.values(CiRollupBucket).join(", ")}`);
    if (!headSha || !rebaseKey) return usageFailure(`--${HEAD_FLAG} and --${REBASE_KEY_FLAG} are required`);
    const verdict = resolveWatchTickVerdict(
      lastSeenEntry,
      { headSha, rebaseKey, isRebaseDue: flags[REBASE_DUE_FLAG] === REBASE_DUE_YES, ciBucket, nowEpochSeconds },
      resolvePreferences()
    );
    return { stdout: `VERDICT=${verdict}
`, stderr: "", exitCode: 0 };
  }
  if (subcommand === "forward-hold" /* ForwardHold */) {
    return { stdout: `FORWARD_HOLD=${isForwardStagesInFlight(lastSeenEntry) ? 1 : 0}
`, stderr: "", exitCode: 0 };
  }
  if (subcommand === "post-merge-watch" /* PostMergeWatch */) {
    const postMergeWatch = resolvePostMergeWatch(lastSeenEntry, nowEpochSeconds);
    return {
      stdout: `POST_MERGE_WATCH=${postMergeWatch.state}
BUILD_DECISION=${postMergeWatch.decisionId ?? ""}
BUILD_DECISION_CHOICE=${postMergeWatch.choice ?? ""}
`,
      stderr: "",
      exitCode: 0
    };
  }
  return usageFailure(`unknown subcommand ${subcommand ?? "(none)"}`);
}
function resolvePluginRoot(env = process.env) {
  return env.CLAUDE_PLUGIN_ROOT || env.CURSOR_PLUGIN_ROOT || dirname(dirname(fileURLToPath(import.meta.url)));
}

// src/pr-watch/watchPreferences.ts
function parseMaxCatchUpRebases(configuredValue) {
  if (configuredValue === UNBOUNDED_PREFERENCE_VALUE) return null;
  const spelled = typeof configuredValue === "number" ? String(configuredValue) : configuredValue;
  return typeof spelled === "string" && POSITIVE_INTEGER.test(spelled) ? Number(spelled) : void 0;
}
var readUserPreferences = (homeDir) => asRecord(readJsonRecord(join(homeDir, ...USER_PREFERENCES_PATH_SEGMENTS)).preferences);
function readPreferenceLayers(homeDir, pluginRoot) {
  return [readUserPreferences(homeDir), readJsonRecord(join(pluginRoot, ...PREFERENCE_DEFAULTS_PATH_SEGMENTS))];
}
function pickPreferenceValue(preferenceLayers, preferenceKey) {
  const configuredValue = preferenceLayers.map((layer) => layer[preferenceKey]).find((layerValue) => layerValue != null);
  return typeof configuredValue === "string" ? configuredValue : void 0;
}
function resolveWatchPreferences(homeDir = homedir(), pluginRoot = resolvePluginRoot()) {
  const preferenceLayers = readPreferenceLayers(homeDir, pluginRoot);
  const [userPreferences, shippedDefaults] = preferenceLayers;
  const autoRebase = pickPreferenceValue(preferenceLayers, AUTO_REBASE_PREFERENCE_KEY);
  const userCap = parseMaxCatchUpRebases(userPreferences[MAX_CATCH_UP_REBASES_PREFERENCE_KEY]);
  const shippedCap = parseMaxCatchUpRebases(shippedDefaults[MAX_CATCH_UP_REBASES_PREFERENCE_KEY]);
  const lifetimeSecondsOf = (configuredValue) => typeof configuredValue === "string" ? WATCHER_LIFETIME_SECONDS[configuredValue] : void 0;
  return {
    autoRebase,
    maxCatchUpRebases: userCap !== void 0 ? userCap : shippedCap ?? null,
    watcherLifetimeSeconds: lifetimeSecondsOf(userPreferences[WATCHER_LIFETIME_PREFERENCE_KEY]) ?? lifetimeSecondsOf(shippedDefaults[WATCHER_LIFETIME_PREFERENCE_KEY])
  };
}

// src/pr-watch/cli.ts
function readLastSeenFromStdin() {
  try {
    return readFileSync(0, "utf-8");
  } catch {
    return "";
  }
}
var outcome = runPrWatchVerdictCommand(process.argv.slice(2), readLastSeenFromStdin(), () => resolveWatchPreferences());
process.stderr.write(outcome.stderr);
process.stdout.write(outcome.stdout);
process.exitCode = outcome.exitCode;
