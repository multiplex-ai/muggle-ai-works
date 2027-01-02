import { BOARD_VOCABULARY, TASK_ID_PREFIXES, UNSORTED_BUCKET_ID } from "../constants.js";
import { WorkSessionAgent } from "../../watch/types.js";
import { latestIso } from "../text.js";
import { TaskStatus, type AssembleInput, type BoardTask, type DeclaredTask, type SessionEvidence, type TaskEvidence } from "../types.js";
import { deriveTaskStatus, isTaskArchived } from "./task-status.js";

/** The board task id of a declared task; an id that already names its source, such as `claude:<session>`, is kept. */
export function declaredTaskIdOf(ledgerTaskId: string): string {
  return Object.values(TASK_ID_PREFIXES).some((prefix) => ledgerTaskId.startsWith(prefix)) ? ledgerTaskId : `${TASK_ID_PREFIXES.declared}${ledgerTaskId}`;
}

function declaredEvidenceOf(declared: DeclaredTask): TaskEvidence {
  return {
    id: declaredTaskIdOf(declared.id),
    goal: declared.goal ?? declared.id,
    ...(typeof declared.parentId === "string" ? { parentId: declaredTaskIdOf(declared.parentId) } : {}),
    sessions: [],
    deliverables: declared.deliverables,
    hasOpenDecision: false,
    hasLiveWatcher: false,
    updatedAt: declared.updatedAt,
  };
}

function sessionTaskIdOf(evidence: SessionEvidence): string {
  const prefix = evidence.session.agent === WorkSessionAgent.Codex ? TASK_ID_PREFIXES.codex : TASK_ID_PREFIXES.claude;
  return `${prefix}${evidence.session.sessionId}`;
}

// Walking up from the task must never come back to it; a link that would is dropped.
function isCycleFree(taskId: string, parentId: string, parentOf: Map<string, string | undefined>): boolean {
  const seen = new Set<string>([taskId]);
  for (let current: string | undefined = parentId; current !== undefined; current = parentOf.get(current)) {
    if (seen.has(current)) return false;
    seen.add(current);
  }
  return true;
}

/**
 * Merge every source into one list of tasks. A session that joined a declared
 * task is filed under it; any other session is its own task. A slot is its own
 * task, linked to its watcher owner's task, else to the task of a session
 * whose record lists its PR. The user's own links win over every source, and
 * a ledger's declared parent over the fallbacks.
 *
 * Output shape: `[{ id: "slot:csv-export", goal: "CSV export", status: "waiting", parentId: "claude:bbd7…", childIds: [], bucketId: "unsorted", … }]`
 */
export function assembleTasks(input: AssembleInput): BoardTask[] {
  const evidenceById = new Map<string, TaskEvidence>();
  const declaredParentOf = new Map<string, string>();
  const declaredTaskOfSession = new Map<string, string>();
  for (const declared of input.declared) {
    const evidence = declaredEvidenceOf(declared);
    evidenceById.set(evidence.id, evidence);
    if (evidence.parentId !== undefined) declaredParentOf.set(evidence.id, evidence.parentId);
    for (const sessionId of declared.sessionIds) declaredTaskOfSession.set(sessionId, evidence.id);
  }
  const sessionTaskOf = new Map<string, string>();
  const taskOfPullRequest = new Map<string, string>();
  for (const sessionEvidence of input.sessions) {
    const declaredTaskId = declaredTaskOfSession.get(sessionEvidence.session.sessionId);
    const taskId = declaredTaskId ?? sessionTaskIdOf(sessionEvidence);
    const existing = evidenceById.get(taskId);
    if (existing === undefined) {
      evidenceById.set(taskId, {
        id: taskId,
        goal: sessionEvidence.goal,
        sessions: [sessionEvidence.session],
        deliverables: [],
        hasOpenDecision: false,
        hasLiveWatcher: false,
        updatedAt: sessionEvidence.session.updatedAt,
      });
    } else {
      existing.sessions.push(sessionEvidence.session);
      existing.updatedAt = latestIso([existing.updatedAt, sessionEvidence.session.updatedAt]);
    }
    sessionTaskOf.set(sessionEvidence.session.sessionId, taskId);
    for (const link of sessionEvidence.pullRequestLinks) if (!taskOfPullRequest.has(link)) taskOfPullRequest.set(link, taskId);
  }
  const fallbackParentOf = new Map<string, string>();
  for (const slot of input.evidence) {
    evidenceById.set(slot.id, { ...slot, sessions: [...slot.sessions], deliverables: [...slot.deliverables] });
    const ownerTask = slot.ownerSessionId === undefined ? undefined : (declaredTaskOfSession.get(slot.ownerSessionId) ?? sessionTaskOf.get(slot.ownerSessionId));
    const listingTask = slot.deliverables.map((deliverable) => (deliverable.link === undefined ? undefined : taskOfPullRequest.get(deliverable.link))).find((taskId) => taskId !== undefined);
    const fallbackParent = slot.parentId ?? ownerTask ?? listingTask;
    if (fallbackParent !== undefined && fallbackParent !== slot.id) fallbackParentOf.set(slot.id, fallbackParent);
  }

  const parentOf = new Map<string, string | undefined>();
  for (const taskId of evidenceById.keys()) {
    const userLink = input.layout.parentLinks[taskId];
    const candidate = userLink === null ? undefined : (userLink ?? declaredParentOf.get(taskId) ?? fallbackParentOf.get(taskId));
    parentOf.set(taskId, candidate !== undefined && evidenceById.has(candidate) ? candidate : undefined);
  }
  for (const [taskId, parentId] of parentOf) if (parentId !== undefined && !isCycleFree(taskId, parentId, parentOf)) parentOf.set(taskId, undefined);

  const childIdsOf = new Map<string, string[]>();
  for (const [taskId, parentId] of parentOf) if (parentId !== undefined) childIdsOf.set(parentId, [...(childIdsOf.get(parentId) ?? []), taskId]);
  const bucketIds = new Set(input.layout.buckets.map((bucket) => bucket.id));
  const statusOf = new Map<string, TaskStatus>();
  for (const evidence of evidenceById.values()) statusOf.set(evidence.id, deriveTaskStatus(evidence, input.nowMs));
  const needsYouBelow = (taskId: string, seen: Set<string> = new Set()): boolean =>
    (childIdsOf.get(taskId) ?? []).some((childId) => {
      if (seen.has(childId)) return false;
      seen.add(childId);
      return statusOf.get(childId) === TaskStatus.NeedsYou || needsYouBelow(childId, seen);
    });

  const rankOf = new Map(BOARD_VOCABULARY.statuses.map((status) => [status.id, status.rank]));
  const tasks: BoardTask[] = [...evidenceById.values()].map((evidence) => {
    const status = statusOf.get(evidence.id) ?? TaskStatus.Stale;
    const filedBucket = input.layout.taskBuckets[evidence.id];
    const parentId = parentOf.get(evidence.id);
    return {
      id: evidence.id,
      goal: evidence.goal,
      status: status,
      ...(parentId === undefined ? {} : { parentId: parentId }),
      childIds: childIdsOf.get(evidence.id) ?? [],
      bucketId: filedBucket !== undefined && bucketIds.has(filedBucket) ? filedBucket : UNSORTED_BUCKET_ID,
      accountIds: [...new Set(evidence.sessions.map((session) => session.accountId).filter((accountId): accountId is string => accountId !== undefined))],
      sessions: evidence.sessions,
      deliverables: evidence.deliverables,
      updatedAt: evidence.updatedAt,
      hasSubTaskNeedingYou: needsYouBelow(evidence.id),
      isArchived: isTaskArchived(status, evidence.updatedAt, input.nowMs),
    };
  });
  return tasks.sort((first, second) => (rankOf.get(first.status) ?? 0) - (rankOf.get(second.status) ?? 0) || Date.parse(second.updatedAt) - Date.parse(first.updatedAt));
}
