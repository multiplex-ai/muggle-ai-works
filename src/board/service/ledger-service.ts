import { parsePrUrl } from "../../pr-walkthrough/gh.js";
import { enumValueOf } from "../../watch/field-parsers.js";
import { DELIVERABLE_STATES_BY_KIND } from "../constants.js";
import { appendLedgerEntry, createDeclaredTaskId, isDeclaredTaskId } from "../store/ledger-store.js";
import { clipText } from "../text.js";
import { DeliverableKind, DeliverableState, LedgerEntryKind, type DeclarationOutcome, type DeclarationRequest, type LedgerEntry } from "../types.js";

function refused(error: string): DeclarationOutcome {
  return { error: error };
}

function deliverableEntryOf(request: DeclarationRequest, at: string): LedgerEntry | string {
  const deliverableKind = request.deliverableKind;
  if (deliverableKind === undefined) return "name the deliverable's kind";
  const allowedStates = DELIVERABLE_STATES_BY_KIND[deliverableKind];
  const state = enumValueOf(DeliverableState, request.state);
  if (state === undefined || !allowedStates.includes(state)) return `a ${deliverableKind} is one of: ${allowedStates.join(", ")}`;
  const pullRequest = request.link === undefined ? null : parsePrUrl(request.link);
  if (deliverableKind === DeliverableKind.PullRequest && pullRequest === null) return "a PR needs its URL";
  const title = request.title ?? (pullRequest === null ? undefined : `${pullRequest.repo.split("/").pop()}#${pullRequest.prNumber}`);
  if (title === undefined || title.trim() === "") return `a ${deliverableKind} needs a title`;
  return {
    kind: LedgerEntryKind.Deliverable,
    at: at,
    deliverableKind: deliverableKind,
    title: clipText(title),
    state: state,
    ...(request.link === undefined ? {} : { link: request.link }),
  };
}

/**
 * Record one declaration in a task's ledger: a new task with its goal, a
 * deliverable at its latest state, a parent link, or a session joining the
 * task. A new task may carry its parent and first session in the same call.
 */
export function declareInLedger(ledgerDir: string, request: DeclarationRequest, now: Date): DeclarationOutcome {
  const at = now.toISOString();
  if (request.taskId !== undefined && !isDeclaredTaskId(request.taskId)) return refused("a task id is lowercase letters, digits and dashes");
  if (request.kind === LedgerEntryKind.Task) {
    if (request.goal === undefined || request.goal.trim() === "") return refused("a task needs its goal");
    const taskId = request.taskId ?? createDeclaredTaskId();
    appendLedgerEntry(ledgerDir, taskId, { kind: LedgerEntryKind.Task, at: at, goal: clipText(request.goal) });
    if (request.parentId !== undefined) appendLedgerEntry(ledgerDir, taskId, { kind: LedgerEntryKind.Parent, at: at, parentId: request.parentId });
    if (request.sessionId !== undefined) appendLedgerEntry(ledgerDir, taskId, { kind: LedgerEntryKind.Session, at: at, sessionId: request.sessionId });
    return { taskId: taskId };
  }
  const taskId = request.taskId;
  if (taskId === undefined) return refused("name the task");
  let entry: LedgerEntry | string;
  if (request.kind === LedgerEntryKind.Deliverable) entry = deliverableEntryOf(request, at);
  else if (request.kind === LedgerEntryKind.Parent) entry = request.parentId === undefined ? "name the parent, or none to unlink" : { kind: request.kind, at: at, parentId: request.parentId };
  else entry = request.sessionId === undefined ? "name the session" : { kind: request.kind, at: at, sessionId: request.sessionId };
  if (typeof entry === "string") return refused(entry);
  appendLedgerEntry(ledgerDir, taskId, entry);
  return { taskId: taskId };
}
