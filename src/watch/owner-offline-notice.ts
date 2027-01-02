import { writeFileSync } from "../service-isolation/guarded-fs.js";
import { join } from "path";
import { LOOP_REPLY_MARKER } from "../guardrails/constants.js";
import { LAST_SEEN_FILE_NAME } from "../pr-watch/constants.js";
import { asRecord, readJsonRecord } from "../pr-watch/slotFiles.js";
import {
  OWNER_OFFLINE_ADOPT_COMMAND,
  OWNER_OFFLINE_NOTICE_FIELD,
  OWNER_UNWOKEN_OUTCOMES,
  POST_SIGNATURE_PREFIX,
  POST_SIGNATURE_REPOSITORY_URL,
  WATCH_POST_SIGNATURE_COMMAND,
} from "./constants.js";
import {
  OwnerOfflineReason,
  WatcherRecoveryOutcome,
  WorkSessionAgent,
  WatchEventKind,
  type CommandRunner,
  type OwnerOfflineNotice,
  type WatcherRecovery,
  type WatchEvent,
  type WatchSlotAssessment,
} from "./types.js";

// The recovery's own slot and every other slot of the owner's it named in `--also`: the wake reaches all of them, or none.
function wakeTargetsOf(recovery: WatcherRecovery, assessments: WatchSlotAssessment[]): WatchSlotAssessment[] {
  const alsoSlugs = new Set((recovery.otherPendingWakes ?? []).map((pending) => pending.slotSlug));
  return assessments.filter(
    (assessment) =>
      assessment.ownerSessionId === recovery.ownerSessionId && (assessment.slotDir === recovery.slotDir || alsoSlugs.has(assessment.slug)),
  );
}

function offlineReasonOf(recovery: WatcherRecovery, isOwnerRunning: boolean): OwnerOfflineReason | undefined {
  if (recovery.outcome === WatcherRecoveryOutcome.AwaitingUsageLimitReset) return OwnerOfflineReason.UsageLimited;
  return !isOwnerRunning && OWNER_UNWOKEN_OUTCOMES.has(recovery.outcome) ? OwnerOfflineReason.Ended : undefined;
}

/**
 * The PRs to tell that their owner session is offline: every slot a recovery
 * this tick could not deliver its loop's report to, because the owner has ended
 * and would not come back, or the account sits at a usage limit. A recovery
 * exists only for a slot whose loop reported, so each one has work due.
 *
 * Output shape: `[{ slotSlug: "csv-export", slotDir: "…", pr: { repo: "o/r", number: 7, url: "…" }, reason: "ended" }]`
 *
 * @param isOwnerRunning - Whether Claude still runs the owner session, by its id.
 * @param usageLimitResetsAtMs - When the account's usage limit lifts, if the cache names it.
 */
export function planOwnerOfflineNotices(
  recoveries: WatcherRecovery[],
  assessments: WatchSlotAssessment[],
  isOwnerRunning: (ownerSessionId: string) => boolean,
  usageLimitResetsAtMs?: number,
): OwnerOfflineNotice[] {
  const notices: OwnerOfflineNotice[] = [];
  for (const recovery of recoveries) {
    // An idle or unavailable rollout says nothing about a Claude session ending.
    if (recovery.ownerAgent === WorkSessionAgent.Codex) continue;
    const reason = offlineReasonOf(recovery, isOwnerRunning(recovery.ownerSessionId));
    if (reason === undefined) continue;
    const untilMs = reason === OwnerOfflineReason.UsageLimited ? usageLimitResetsAtMs : undefined;
    for (const target of wakeTargetsOf(recovery, assessments)) {
      notices.push({
        slotSlug: target.slug,
        slotDir: target.slotDir,
        pr: target.pr,
        reason: reason,
        ...(untilMs === undefined ? {} : { untilMs: untilMs }),
      });
    }
  }
  return notices;
}

// What `plugin/scripts/sign-body.sh --mode loop` appends: the marker keeps the loop from waking on the watch's own post.
function signLoopPost(body: string): string {
  return `${body}\n\n${LOOP_REPLY_MARKER}\n${POST_SIGNATURE_PREFIX}\`${WATCH_POST_SIGNATURE_COMMAND}\` · [Muggle Works](${POST_SIGNATURE_REPOSITORY_URL})_\n`;
}

function offlineStateOf(notice: OwnerOfflineNotice): string {
  if (notice.reason === OwnerOfflineReason.Ended) return "ended";
  if (notice.untilMs === undefined) return "usage-limited";
  return `usage-limited until ${new Date(notice.untilMs).toISOString().replace(/\.\d{3}Z$/, "Z")}`;
}

/**
 * The signed PR comment telling reviewers the owner session is offline and how to take the PR over.
 *
 * Output shape: `"The Claude Code session that owns this PR is offline (ended). Open decisions above still apply; …\n\n<!-- muggle-do:bot -->\n🤖 _Posted by …"`
 */
export function composeOwnerOfflineNotice(notice: OwnerOfflineNotice): string {
  return signLoopPost(
    `The Claude Code session that owns this PR is offline (${offlineStateOf(notice)}). Open decisions above still apply; ` +
      `to take over, run \`${OWNER_OFFLINE_ADOPT_COMMAND} ${notice.slotSlug}\` in a new session.`,
  );
}

function prKeyOf(notice: Pick<OwnerOfflineNotice, "pr">): string {
  return `${notice.pr.repo}#${notice.pr.number}`;
}

function readNoticeCommentId(slotDir: string, prKey: string): number | undefined {
  const commentId = asRecord(readJsonRecord(join(slotDir, LAST_SEEN_FILE_NAME))[prKey])[OWNER_OFFLINE_NOTICE_FIELD];
  return typeof commentId === "number" ? commentId : undefined;
}

// The whole file is rewritten, so every other field of every entry is kept as read.
function writeNoticeCommentId(slotDir: string, prKey: string, commentId: number | null): void {
  const lastSeenPath = join(slotDir, LAST_SEEN_FILE_NAME);
  const lastSeen = readJsonRecord(lastSeenPath);
  lastSeen[prKey] = { ...asRecord(lastSeen[prKey]), [OWNER_OFFLINE_NOTICE_FIELD]: commentId };
  writeFileSync(lastSeenPath, `${JSON.stringify(lastSeen, null, 2)}\n`);
}

function postComment(notice: OwnerOfflineNotice, runCommand: CommandRunner): number | undefined {
  const outcome = runCommand("gh", [
    "api",
    "--method",
    "POST",
    `repos/${notice.pr.repo}/issues/${notice.pr.number}/comments`,
    "-f",
    `body=${composeOwnerOfflineNotice(notice)}`,
    "--jq",
    ".id",
  ]);
  if (outcome === null || outcome.exitCode !== 0) return undefined;
  const commentId = Number(outcome.stdout.trim());
  return Number.isInteger(commentId) && commentId > 0 ? commentId : undefined;
}

/**
 * Post each planned notice once per offline spell: a PR whose slot already
 * records a notice comment gets no second one. A post that fails records
 * nothing, so the next tick tries again.
 */
export function postOwnerOfflineNotices(notices: OwnerOfflineNotice[], runCommand: CommandRunner, at: string): WatchEvent[] {
  const events: WatchEvent[] = [];
  for (const notice of notices) {
    const prKey = prKeyOf(notice);
    if (readNoticeCommentId(notice.slotDir, prKey) !== undefined) continue;
    const commentId = postComment(notice, runCommand);
    if (commentId === undefined) {
      events.push({ at: at, kind: WatchEventKind.OwnerOfflineNoticeFailed, subject: prKey, message: `could not tell the PR its owner is ${offlineStateOf(notice)}` });
      continue;
    }
    writeNoticeCommentId(notice.slotDir, prKey, commentId);
    events.push({ at: at, kind: WatchEventKind.OwnerOfflineNoticed, subject: prKey, message: `told the PR its owner is ${offlineStateOf(notice)} (comment ${commentId})` });
  }
  return events;
}

/** Forget the notice of every slot whose owner this tick woke, so a later offline spell is told again. */
export function clearOwnerOfflineNotices(recoveries: WatcherRecovery[], assessments: WatchSlotAssessment[]): void {
  for (const recovery of recoveries) {
    if (recovery.outcome !== WatcherRecoveryOutcome.Resumed) continue;
    for (const target of wakeTargetsOf(recovery, assessments)) {
      const prKey = prKeyOf(target);
      if (readNoticeCommentId(target.slotDir, prKey) !== undefined) writeNoticeCommentId(target.slotDir, prKey, null);
    }
  }
}
