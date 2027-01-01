import { readFileSync } from 'fs';
import { spawnSync } from 'child_process';
import { homedir } from 'os';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

// src/pr-watch/cli.ts

// src/pr-decision/constants.ts
var DECISION_HEADING = "### Muggle AI needs a decision";
var TICKET_DECISION_LINE = /^Decision `([A-Za-z0-9._-]+)`(?: on \S+)?$/m;
var REPLY_OPTION_ANSWER = /^\/muggle\s+(\d+)(?:\s|$)/;
var REPLY_OTHER_ANSWER = /^\/muggle\s+other:\s*(\S[\s\S]*)$/;
var REPLY_ADDRESSABLE_DECISION_ID_SOURCE = "[A-Za-z][A-Za-z0-9._-]*";
var REPLY_ID_OPTION_ANSWER = new RegExp(
  `^/muggle\\s+(?<id>${REPLY_ADDRESSABLE_DECISION_ID_SOURCE})\\s+(?<option>[0-9]+)\\b`
);
var REPLY_ID_OTHER_ANSWER = new RegExp(
  `^/muggle\\s+(?<id>${REPLY_ADDRESSABLE_DECISION_ID_SOURCE})\\s+other:\\s*(?<text>.+)`,
  "s"
);
var POST_SIGNATURE_PREFIX = "\u{1F916} _Posted by ";
var OTHER_CHOICE_LABEL = "other";
var LINEAR_KEY_MISSING_REASON = "LINEAR_API_KEY is not set where this agent runs";
var LINEAR_API_URL = "https://api.linear.app/graphql";
var LINEAR_API_KEY_ENV = "LINEAR_API_KEY";
var LINEAR_REQUEST_TIMEOUT_MS = 15e3;
var LINEAR_CHILD_TIMEOUT_MS = LINEAR_REQUEST_TIMEOUT_MS + 5e3;
var LINEAR_COMMENTS_PAGE_SIZE = 100;
var LINEAR_COMMENTS_QUERY = `query DecisionComments($id: String!) { issue(id: $id) { comments(first: ${LINEAR_COMMENTS_PAGE_SIZE}) { nodes { id body createdAt parent { id } user { name } botActor { id } } } } }`;
var LINEAR_REQUEST_SCRIPT = `
const chunks = [];
process.stdin.on("data", (chunk) => chunks.push(chunk));
process.stdin.on("end", async () => {
  const print = (response) => process.stdout.write(JSON.stringify(response));
  try {
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const response = await fetch(${JSON.stringify(LINEAR_API_URL)}, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: process.env[${JSON.stringify(LINEAR_API_KEY_ENV)}] },
      body: JSON.stringify({ query: payload.query, variables: payload.variables }),
      signal: AbortSignal.timeout(${LINEAR_REQUEST_TIMEOUT_MS}),
    });
    if (!response.ok) return print({ data: null, errorMessage: "HTTP " + response.status });
    const body = await response.json();
    const firstError = Array.isArray(body.errors) && body.errors.length > 0 ? body.errors[0] : null;
    if (firstError) return print({ data: null, errorMessage: String(firstError.message || "GraphQL error") });
    return print({ data: body.data === undefined ? null : body.data, errorMessage: null });
  } catch (error) {
    return print({ data: null, errorMessage: String(error && error.message ? error.message : error) });
  }
});
`;

// src/pr-decision/linearRunner.ts
function failureResponse(reason, apiKey) {
  return { data: null, errorMessage: reason.split(apiKey).join("[redacted]").split(/\r?\n/)[0] };
}
function createLinearRunner(environment) {
  const apiKey = environment[LINEAR_API_KEY_ENV];
  if (apiKey === void 0 || apiKey === "") return null;
  return (query, variables) => {
    const child = spawnSync(process.execPath, ["-e", LINEAR_REQUEST_SCRIPT], {
      input: JSON.stringify({ query, variables }),
      env: environment,
      encoding: "utf8",
      timeout: LINEAR_CHILD_TIMEOUT_MS,
      windowsHide: true
    });
    if (child.error !== void 0) return failureResponse(`Linear request did not run: ${child.error.message}`, apiKey);
    if (child.status !== 0) return failureResponse(`Linear request exited with status ${child.status}`, apiKey);
    try {
      const parsed = JSON.parse(child.stdout);
      const errorMessage = typeof parsed.errorMessage === "string" ? parsed.errorMessage : null;
      if (errorMessage !== null) return failureResponse(errorMessage, apiKey);
      return { data: parsed.data ?? null, errorMessage: null };
    } catch {
      return failureResponse("Linear request printed an unreadable answer", apiKey);
    }
  };
}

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
var WATERMARK_SAFE_LINEAR_ID = /^[A-Za-z0-9-]+$/;
var TICKET_ANSWERED_LINE_PREFIX = "ANSWERED";
var TICKET_ERROR_LINE_PREFIX = "ERROR";
var LAST_SEEN_UNREADABLE_REASON = "could not read last_seen.json";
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
var PR_WATCH_VERDICT_USAGE = "usage: pr-watch-verdict.mjs arm-floors --pr-key <owner/repo#n> --head <sha> --rebase-key <head..base-tip> [--body-reviews <ids>] [--conversation-comments <ids>] [--unanswered-threads <comment:review,...>] < last_seen.json\n       pr-watch-verdict.mjs tick --pr-key <owner/repo#n> --head <sha> --rebase-key <head..base-tip> --rebase-due <yes|no> --ci <red|pending|green> < last_seen.json\n       pr-watch-verdict.mjs forward-hold --pr-key <owner/repo#n> < last_seen.json\n       pr-watch-verdict.mjs post-merge-watch --pr-key <owner/repo#n> < last_seen.json\n       pr-watch-verdict.mjs ticket-answers --pr-key <owner/repo#n> < last_seen.json";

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

// src/pr-decision/types.ts
var DecisionState = /* @__PURE__ */ ((DecisionState2) => {
  DecisionState2["Open"] = "open";
  DecisionState2["Answered"] = "answered";
  DecisionState2["Defaulted"] = "defaulted";
  return DecisionState2;
})(DecisionState || {});
var DecisionChannel = /* @__PURE__ */ ((DecisionChannel2) => {
  DecisionChannel2["Chat"] = "chat";
  DecisionChannel2["PullRequest"] = "pr";
  DecisionChannel2["SpecDocument"] = "spec";
  DecisionChannel2["Ticket"] = "ticket";
  return DecisionChannel2;
})(DecisionChannel || {});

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
function resolveOpenTicketDecisions(lastSeenEntry) {
  const openTicketDecisions = [];
  for (const [decisionId, decision] of openDecisionRecords(lastSeenEntry)) {
    if (decision.channel !== "ticket" /* Ticket */) continue;
    const { ticketIssueId, ticketCommentId } = decision;
    if (typeof ticketIssueId !== "string" || !WATERMARK_SAFE_LINEAR_ID.test(ticketIssueId)) continue;
    if (typeof ticketCommentId !== "string" || ticketCommentId === "") continue;
    openTicketDecisions.push({ decisionId, ticketIssueId });
  }
  return openTicketDecisions;
}
function formatOpenDecisions(openDecisions) {
  return openDecisions.map((decision) => `${decision.decisionId}${DECISION_COMMENT_SEPARATOR}${decision.commentId}`).join(STATE_LIST_SEPARATOR);
}
function formatOpenDocumentDecisions(openDocumentDecisions) {
  return openDocumentDecisions.map((decision) => `${decision.decisionId}${DECISION_COMMENT_SEPARATOR}${decision.documentPath}`).join(STATE_LIST_SEPARATOR);
}
function formatOpenTicketDecisions(openTicketDecisions) {
  return openTicketDecisions.map((decision) => `${decision.decisionId}${DECISION_COMMENT_SEPARATOR}${decision.ticketIssueId}`).join(STATE_LIST_SEPARATOR);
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
    openDocumentDecisions: resolveOpenDocumentDecisions(lastSeenEntry),
    openTicketDecisions: resolveOpenTicketDecisions(lastSeenEntry)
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

// src/pr-decision/decisionLinear.ts
function listLinearComments(issueId, runLinear) {
  const response = runLinear(LINEAR_COMMENTS_QUERY, { id: issueId });
  if (response.errorMessage !== null) return { failure: `Linear could not list the comments: ${response.errorMessage}` };
  const nodes = response.data?.issue?.comments?.nodes;
  if (!Array.isArray(nodes)) return { failure: "Linear could not list the comments: unexpected response" };
  return nodes.filter((node) => typeof node.id === "string" && typeof node.body === "string").map((node) => ({
    commentId: node.id,
    body: node.body,
    createdAt: typeof node.createdAt === "string" ? node.createdAt : "",
    parentId: typeof node.parent?.id === "string" ? node.parent.id : null,
    authorName: typeof node.user?.name === "string" ? node.user.name : null,
    isBot: node.botActor !== null && node.botActor !== void 0
  }));
}

// src/pr-decision/decisionStore.ts
function nullableNumber(candidate) {
  return typeof candidate === "number" && Number.isFinite(candidate) ? candidate : null;
}
function nullableString(candidate) {
  return typeof candidate === "string" ? candidate : null;
}
function nullableChannel(candidate) {
  return Object.values(DecisionChannel).find((channel) => channel === candidate) ?? null;
}
function toDecisionRecord(candidate) {
  const fields = asRecord(candidate);
  const state = Object.values(DecisionState).find((decisionState) => decisionState === fields.state);
  const commentId = nullableNumber(fields.commentId);
  if (!state || commentId === null) return null;
  return {
    state,
    question: nullableString(fields.question) ?? "",
    options: Array.isArray(fields.options) ? fields.options.filter((option) => typeof option === "string") : [],
    defaultOption: nullableNumber(fields.defaultOption),
    defaultAfterEpochSeconds: nullableNumber(fields.defaultAfterEpochSeconds),
    commentId,
    choice: nullableNumber(fields.choice),
    choiceText: nullableString(fields.choiceText),
    answeredBy: nullableString(fields.answeredBy),
    answeredAtEpochSeconds: nullableNumber(fields.answeredAtEpochSeconds),
    blocks: nullableString(fields.blocks) ?? "",
    channel: nullableChannel(fields.channel) ?? "pr" /* PullRequest */,
    documentPath: nullableString(fields.documentPath),
    fallbackFrom: nullableChannel(fields.fallbackFrom),
    fallbackReason: nullableString(fields.fallbackReason),
    ticketIssueId: nullableString(fields.ticketIssueId),
    ticketIdentifier: nullableString(fields.ticketIdentifier),
    ticketCommentId: nullableString(fields.ticketCommentId),
    ticketUrl: nullableString(fields.ticketUrl)
  };
}
function decisionRecordsIn(prEntry) {
  const records = {};
  for (const [decisionId, candidate] of Object.entries(asRecord(asRecord(prEntry).decisions))) {
    const record = toDecisionRecord(candidate);
    if (record) records[decisionId] = record;
  }
  return records;
}

// src/comment-body/constants.ts
var QUOTE_LINE = /^ *>/;

// src/comment-body/commentBody.ts
function withoutQuotedLines(body) {
  return body.split(/\r?\n/).filter((line) => !QUOTE_LINE.test(line)).join("\n");
}

// src/pr-decision/decisionLines.ts
function renderReceiptOpening(decisionId) {
  return `Decision ${decisionId}: chose `;
}
function mcpToolNamePattern(hyphenatedSource) {
  return new RegExp(hyphenatedSource.replaceAll("-", "[-_]"), "i");
}
mcpToolNamePattern("muggle-local-telemetry-skill-emit");
mcpToolNamePattern(
  "muggle-local-(execute-test-generation|execute-replay|execute-ios-run)"
);
mcpToolNamePattern("muggle-local-execute-ios-run");
mcpToolNamePattern(
  "muggle-(local-execute-(test-generation|replay)|remote-workflow-start-test-script-replay)"
);
mcpToolNamePattern("muggle-local-telemetry-event-emit");
mcpToolNamePattern("muggle-remote-user-feedback-create");
var LOOP_REPLY_MARKER = "<!-- muggle-do:bot -->";

// src/pr-decision/postSignature.ts
function isMuggleSignedBody(body) {
  return body.includes(LOOP_REPLY_MARKER) || body.includes(POST_SIGNATURE_PREFIX);
}

// src/pr-decision/decisionAnswer.ts
function parseReplyAnswer(body) {
  const trimmedBody = withoutQuotedLines(body).trim();
  const idOtherMatch = REPLY_ID_OTHER_ANSWER.exec(trimmedBody);
  if (idOtherMatch?.groups) {
    return { decisionId: idOtherMatch.groups.id, choice: null, otherText: idOtherMatch.groups.text.trim() };
  }
  const idOptionMatch = REPLY_ID_OPTION_ANSWER.exec(trimmedBody);
  if (idOptionMatch?.groups) {
    return { decisionId: idOptionMatch.groups.id, choice: Number(idOptionMatch.groups.option), otherText: "" };
  }
  const otherMatch = REPLY_OTHER_ANSWER.exec(trimmedBody);
  if (otherMatch) return { decisionId: null, choice: null, otherText: otherMatch[1].trim() };
  const optionMatch = REPLY_OPTION_ANSWER.exec(trimmedBody);
  return optionMatch ? { decisionId: null, choice: Number(optionMatch[1]), otherText: "" } : null;
}
function isOptionOf(record, choice) {
  return Number.isInteger(choice) && choice >= 1 && choice <= record.options.length;
}

// src/pr-decision/decisionTicket.ts
function createdAtMs(comment) {
  const epochMs = Date.parse(comment.createdAt);
  return Number.isNaN(epochMs) ? 0 : epochMs;
}
function isEligibleTicketComment(comment, decisionComment, ticketCommentId) {
  if (comment.isBot || comment.authorName === null || isMuggleSignedBody(comment.body)) return false;
  return decisionComment === void 0 ? comment.parentId === ticketCommentId : createdAtMs(comment) > createdAtMs(decisionComment);
}
function decisionsOpenAt(reply, issueDecisions, comments) {
  const replyMs = createdAtMs(reply);
  return issueDecisions.filter((issueDecision) => {
    const decisionComment = comments.find((comment) => comment.commentId === issueDecision.ticketCommentId);
    const isPostedBefore = decisionComment === void 0 || createdAtMs(decisionComment) < replyMs;
    const settledAt = issueDecision.settledAtEpochSeconds;
    return isPostedBefore && (settledAt === null || (settledAt + 1) * 1e3 > replyMs);
  });
}
function matchReplyToDecision(comment, replyDecisionId, decisionId, ticketCommentId, issueDecisions, comments) {
  if (comment.parentId === ticketCommentId) {
    return replyDecisionId === null || replyDecisionId === decisionId ? "answers" /* Answers */ : "unrelated" /* Unrelated */;
  }
  if (replyDecisionId === null && comment.parentId !== null) return "unrelated" /* Unrelated */;
  if (replyDecisionId !== null && replyDecisionId !== decisionId) return "unrelated" /* Unrelated */;
  const isOwnedByThread = issueDecisions.some(
    (issueDecision) => issueDecision.ticketCommentId === comment.parentId && issueDecision.decisionId === replyDecisionId
  );
  if (isOwnedByThread) return "unrelated" /* Unrelated */;
  const candidates = decisionsOpenAt(comment, issueDecisions, comments).filter(
    (issueDecision) => replyDecisionId === null || issueDecision.decisionId === replyDecisionId
  );
  if (!candidates.some((issueDecision) => issueDecision.ticketCommentId === ticketCommentId)) return "unrelated" /* Unrelated */;
  return candidates.length > 1 ? "ambiguous" /* Ambiguous */ : "answers" /* Answers */;
}
function resolveTicketDecisionRecord(record, decisionId, comments, issueDecisions) {
  const ticketCommentId = record.ticketCommentId;
  const unresolved = { answer: null, isAmbiguous: false, isDecisionCommentUnlisted: false };
  if (record.state !== "open" /* Open */ || ticketCommentId === null) return unresolved;
  const decisionComment = comments.find((comment) => comment.commentId === ticketCommentId);
  const isDecisionCommentUnlisted = decisionComment === void 0;
  let isAmbiguous = false;
  const byCreation = [...comments].sort((first, second) => createdAtMs(first) - createdAtMs(second));
  for (const comment of byCreation) {
    if (comment.commentId === ticketCommentId || !isEligibleTicketComment(comment, decisionComment, ticketCommentId)) continue;
    const reply = parseReplyAnswer(comment.body);
    if (reply === null || reply.choice !== null && !isOptionOf(record, reply.choice)) continue;
    const match = matchReplyToDecision(comment, reply.decisionId, decisionId, ticketCommentId, issueDecisions, comments);
    if (match === "ambiguous" /* Ambiguous */) isAmbiguous = true;
    if (match !== "answers" /* Answers */) continue;
    const answer = {
      choice: reply.choice,
      choiceText: reply.choice === null ? reply.otherText : record.options[reply.choice - 1],
      answeredBy: comment.authorName,
      answerCommentId: comment.commentId
    };
    return { answer, isAmbiguous, isDecisionCommentUnlisted };
  }
  return { answer: null, isAmbiguous, isDecisionCommentUnlisted };
}
function parseTicketDecisionId(comment) {
  if (comment.parentId !== null || !isMuggleSignedBody(comment.body) || !comment.body.startsWith(DECISION_HEADING)) return null;
  return TICKET_DECISION_LINE.exec(comment.body)?.[1] ?? null;
}
function receiptSettledAtEpochSeconds(comments, ticketCommentId, decisionId) {
  const receipt = comments.find((comment) => isTicketReceipt(comment, ticketCommentId, decisionId));
  return receipt === void 0 ? null : Math.floor(createdAtMs(receipt) / 1e3);
}
function ticketDecisionsOnIssue(comments, records, ticketIssueId) {
  const recorded = Object.entries(records).flatMap(
    ([decisionId, record]) => record.channel === "ticket" /* Ticket */ && record.ticketIssueId === ticketIssueId && record.ticketCommentId !== null ? [
      {
        decisionId,
        ticketCommentId: record.ticketCommentId,
        settledAtEpochSeconds: record.state === "open" /* Open */ ? null : record.answeredAtEpochSeconds
      }
    ] : []
  );
  const listed = comments.flatMap((comment) => {
    const decisionId = parseTicketDecisionId(comment);
    if (decisionId === null || recorded.some((issueDecision) => issueDecision.ticketCommentId === comment.commentId)) return [];
    return [
      {
        decisionId,
        ticketCommentId: comment.commentId,
        settledAtEpochSeconds: receiptSettledAtEpochSeconds(comments, comment.commentId, decisionId)
      }
    ];
  });
  return [...recorded, ...listed];
}
function isTicketReceipt(comment, ticketCommentId, decisionId) {
  return comment.parentId === ticketCommentId && isMuggleSignedBody(comment.body) && comment.body.startsWith(renderReceiptOpening(decisionId));
}

// src/pr-watch/ticketAnswers.ts
function isJsonText(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}
function resolveTicketAnswerLines(lastSeenJson, prKey, resolveLinearRunner) {
  if (!isJsonText(lastSeenJson)) return [`${TICKET_ERROR_LINE_PREFIX} ${LAST_SEEN_UNREADABLE_REASON}`];
  const lastSeenEntry = lastSeenEntryFor(lastSeenJson, prKey);
  const openTicketDecisions = resolveOpenTicketDecisions(lastSeenEntry);
  if (openTicketDecisions.length === 0) return [];
  const runLinear = resolveLinearRunner();
  if (runLinear === null) return [`${TICKET_ERROR_LINE_PREFIX} ${LINEAR_KEY_MISSING_REASON}`];
  const records = decisionRecordsIn(lastSeenEntry);
  const commentsByIssueId = /* @__PURE__ */ new Map();
  const answerLines = [];
  for (const { decisionId, ticketIssueId } of openTicketDecisions) {
    const record = records[decisionId];
    if (record === void 0) continue;
    const listed = commentsByIssueId.get(ticketIssueId);
    if (listed !== void 0 && !Array.isArray(listed)) continue;
    const comments = listed ?? listLinearComments(ticketIssueId, runLinear);
    commentsByIssueId.set(ticketIssueId, comments);
    if (!Array.isArray(comments)) {
      answerLines.push(`${TICKET_ERROR_LINE_PREFIX} ${comments.failure}`);
      continue;
    }
    const { answer } = resolveTicketDecisionRecord(record, decisionId, comments, ticketDecisionsOnIssue(comments, records, ticketIssueId));
    if (answer === null) continue;
    answerLines.push(`${TICKET_ANSWERED_LINE_PREFIX} id=${decisionId} choice=${answer.choice ?? OTHER_CHOICE_LABEL}`);
  }
  return answerLines;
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
function runPrWatchVerdictCommand(commandLine, lastSeenJson, resolvePreferences, nowEpochSeconds = Math.floor(Date.now() / 1e3), resolveLinearRunner = () => createLinearRunner(process.env)) {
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
OPEN_TICKET_DECISIONS=${formatOpenTicketDecisions(evidence.openTicketDecisions)}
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
  if (subcommand === "ticket-answers" /* TicketAnswers */) {
    const answerLines = resolveTicketAnswerLines(lastSeenJson, prKey, resolveLinearRunner);
    return { stdout: answerLines.map((line) => `${line}
`).join(""), stderr: "", exitCode: 0 };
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
