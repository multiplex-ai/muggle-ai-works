import { MAX_SERVICE_ARMS_PER_TICK } from "../constants.js";
import {
  WatchEventKind,
  WatchEventSource,
  type ClaudeJobSummary,
  type TranscriptReadBudget,
  type WatchEvent,
  type WorkSession,
} from "../types.js";
import { PULL_REQUEST_OWNER_RECHECK_MS, PULL_REQUEST_STALE_MS } from "./constants.js";
import {
  PullRequestArmAction,
  type AuthoredPullRequest,
  type FirstMentionFinder,
  type PullRequestArmDecision,
  type PullRequestArmer,
  type PullRequestOwnerRecord,
} from "./types.js";

/**
 * The session that owns each pull request: the background job that opened it
 * (Claude records the PRs a job opens), else the session whose transcript
 * mentions its url first. A found owner is kept for good; a pull request with
 * none is looked at again after `PULL_REQUEST_OWNER_RECHECK_MS`, and one whose
 * search ran out of budget is looked at again next tick.
 *
 * Output shape: `{ ownerByUrl: Map { "https://…/pull/7" => "6f573971-…" }, records: { "https://…/pull/7": { ownerSessionId: "6f573971-…", resolvedAt: "…" } } }`
 */
export function resolvePullRequestOwners(
  pullRequests: AuthoredPullRequest[],
  jobs: ClaudeJobSummary[],
  sessions: WorkSession[],
  previousRecords: Record<string, PullRequestOwnerRecord>,
  nowMs: number,
  findFirstMention: FirstMentionFinder,
  budget: TranscriptReadBudget,
): { ownerByUrl: Map<string, string | undefined>; records: Record<string, PullRequestOwnerRecord> } {
  const records: Record<string, PullRequestOwnerRecord> = {};
  const ownerByUrl = new Map<string, string | undefined>();
  const resolvedAt = new Date(nowMs).toISOString();
  for (const pr of pullRequests) {
    const previous = previousRecords[pr.url];
    if (previous?.ownerSessionId !== undefined || (previous !== undefined && nowMs - Date.parse(previous.resolvedAt) < PULL_REQUEST_OWNER_RECHECK_MS)) {
      records[pr.url] = previous;
      ownerByUrl.set(pr.url, previous.ownerSessionId);
      continue;
    }
    const openingJob = jobs
      .filter((job) => job.sessionId !== undefined && job.pullRequestUrls.includes(pr.url))
      .sort((first, second) => (first.createdAtMs ?? Infinity) - (second.createdAtMs ?? Infinity))[0];
    let ownerSessionId = openingJob?.sessionId;
    if (ownerSessionId === undefined) {
      let earliest: { atMs: number; sessionId: string } | undefined;
      for (const session of sessions) {
        const mentionedAtMs = findFirstMention(session.sessionId, pr.url, budget);
        if (mentionedAtMs !== undefined && (earliest === undefined || mentionedAtMs < earliest.atMs)) {
          earliest = { atMs: mentionedAtMs, sessionId: session.sessionId };
        }
      }
      ownerSessionId = earliest?.sessionId;
    }
    // A search cut short may have missed the owner, so it is not remembered as having none.
    if (ownerSessionId !== undefined || budget.remainingBytes > 0) {
      records[pr.url] = { ...(ownerSessionId === undefined ? {} : { ownerSessionId: ownerSessionId }), resolvedAt: resolvedAt };
    }
    ownerByUrl.set(pr.url, ownerSessionId);
  }
  return { ownerByUrl: ownerByUrl, records: records };
}

function decide(pr: AuthoredPullRequest, action: PullRequestArmAction, reason: string, ownerSessionId?: string): PullRequestArmDecision {
  return {
    repo: pr.repo,
    number: pr.number,
    url: pr.url,
    action: action,
    reason: reason,
    ...(ownerSessionId === undefined ? {} : { ownerSessionId: ownerSessionId }),
    ...(pr.updatedAt === undefined ? {} : { updatedAt: pr.updatedAt }),
  };
}

/**
 * What to do with each open pull request the user authored that no slot
 * watches: arm it under its owner, or say why not. A pull request whose slot
 * was stopped on purpose, one untouched for `PULL_REQUEST_STALE_MS`, and one no
 * session can be tied to are reported and never armed: an owner is never guessed.
 *
 * Output shape: `[{ repo: "o/r", number: 7, url: "…", action: "armed", reason: "owner 6f573971", ownerSessionId: "6f573971-…" }]`
 */
export function planPullRequestArms(
  pullRequests: AuthoredPullRequest[],
  watchedUrls: Set<string>,
  stoppedUrls: Set<string>,
  ownerByUrl: Map<string, string | undefined>,
  nowMs: number,
  maxArms: number = MAX_SERVICE_ARMS_PER_TICK,
): PullRequestArmDecision[] {
  let armsPlanned = 0;
  const decisions: PullRequestArmDecision[] = [];
  for (const pr of pullRequests) {
    if (watchedUrls.has(pr.url)) continue;
    const updatedAtMs = pr.updatedAt === undefined ? Number.NaN : Date.parse(pr.updatedAt);
    const ownerSessionId = ownerByUrl.get(pr.url);
    if (stoppedUrls.has(pr.url)) {
      decisions.push(decide(pr, PullRequestArmAction.Stopped, "its slot was stopped on purpose"));
    } else if (!Number.isNaN(updatedAtMs) && nowMs - updatedAtMs > PULL_REQUEST_STALE_MS) {
      decisions.push(decide(pr, PullRequestArmAction.Stale, `no activity since ${pr.updatedAt}`));
    } else if (ownerSessionId === undefined) {
      decisions.push(decide(pr, PullRequestArmAction.NoOwner, "no session opened or mentions it; arm it from the session that owns it"));
    } else if (armsPlanned >= maxArms) {
      decisions.push(decide(pr, PullRequestArmAction.Deferred, "arm cap reached this pass", ownerSessionId));
    } else {
      armsPlanned++;
      decisions.push(decide(pr, PullRequestArmAction.Armed, `owner ${ownerSessionId.slice(0, 8)}`, ownerSessionId));
    }
  }
  return decisions;
}

/** Carry out the planned arms; a failed arm becomes `arm-failed` with its reason. */
export function executePullRequestArms(
  decisions: PullRequestArmDecision[],
  armPullRequest: PullRequestArmer,
  at: string,
  source: WatchEventSource = WatchEventSource.Tick,
): { decisions: PullRequestArmDecision[]; events: WatchEvent[] } {
  const events: WatchEvent[] = [];
  const executed = decisions.map((decision): PullRequestArmDecision => {
    if (decision.action !== PullRequestArmAction.Armed || decision.ownerSessionId === undefined) return decision;
    const failure = armPullRequest({ repo: decision.repo, number: decision.number, url: decision.url }, decision.ownerSessionId);
    const subject = `${decision.repo}#${decision.number}`;
    if (failure !== undefined) {
      events.push({ at: at, kind: WatchEventKind.PullRequestArmFailed, subject: subject, message: failure, source: source });
      return { ...decision, action: PullRequestArmAction.ArmFailed, reason: failure };
    }
    events.push({ at: at, kind: WatchEventKind.PullRequestArmed, subject: subject, message: `armed under ${decision.ownerSessionId}`, source: source });
    return decision;
  });
  return { decisions: executed, events: events };
}
