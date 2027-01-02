import { parsePrUrl } from "../../pr-walkthrough/gh.js";
import { enumValueOf } from "../../watch/field-parsers.js";
import { DELIVERABLE_STATES_BY_KIND } from "../constants.js";
import { appendLedgerEntry, createDeclaredTaskId, isDeclaredTaskId } from "../store/ledger-store.js";
import { boardError } from "../board-error.js";
import { clipText } from "../text.js";
import {
  BoardErrorCode,
  DeliverableKind,
  DeliverableState,
  LedgerEntryKind,
  type BoardError,
  type DeclarationOutcome,
  type DeclarationRequest,
  type LedgerEntry,
} from "../types.js";

function refused(code: BoardErrorCode, facts: BoardError["facts"] = {}): DeclarationOutcome {
  return { error: boardError(code, facts) };
}

function deliverableEntryOf(request: DeclarationRequest, at: string): LedgerEntry | BoardError {
  const deliverableKind = request.deliverableKind;
  if (deliverableKind === undefined) return boardError(BoardErrorCode.FieldMissing, { field: "deliverableKind" });
  const allowedStates = DELIVERABLE_STATES_BY_KIND[deliverableKind];
  const state = enumValueOf(DeliverableState, request.state);
  if (state === undefined || !allowedStates.includes(state)) {
    return boardError(BoardErrorCode.DeliverableStateInvalid, { deliverableKind: deliverableKind, allowed: allowedStates.join(", ") });
  }
  const pullRequest = request.link === undefined ? null : parsePrUrl(request.link);
  if (deliverableKind === DeliverableKind.PullRequest && pullRequest === null) return boardError(BoardErrorCode.FieldMissing, { field: "url" });
  const title = request.title ?? (pullRequest === null ? undefined : `${pullRequest.repo.split("/").pop()}#${pullRequest.prNumber}`);
  if (title === undefined || title.trim() === "") return boardError(BoardErrorCode.FieldMissing, { field: "title" });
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
  if (request.taskId !== undefined && !isDeclaredTaskId(request.taskId)) return refused(BoardErrorCode.TaskIdInvalid, { taskId: request.taskId });
  if (request.kind === LedgerEntryKind.Task) {
    if (request.goal === undefined || request.goal.trim() === "") return refused(BoardErrorCode.FieldMissing, { field: "goal" });
    const taskId = request.taskId ?? createDeclaredTaskId();
    appendLedgerEntry(ledgerDir, taskId, { kind: LedgerEntryKind.Task, at: at, goal: clipText(request.goal) });
    if (request.parentId !== undefined) appendLedgerEntry(ledgerDir, taskId, { kind: LedgerEntryKind.Parent, at: at, parentId: request.parentId });
    if (request.sessionId !== undefined) appendLedgerEntry(ledgerDir, taskId, { kind: LedgerEntryKind.Session, at: at, sessionId: request.sessionId });
    return { taskId: taskId };
  }
  const taskId = request.taskId;
  if (taskId === undefined) return refused(BoardErrorCode.FieldMissing, { field: "task" });
  let entry: LedgerEntry | BoardError;
  if (request.kind === LedgerEntryKind.Deliverable) entry = deliverableEntryOf(request, at);
  else if (request.kind === LedgerEntryKind.Parent) entry = request.parentId === undefined ? boardError(BoardErrorCode.FieldMissing, { field: "parent" }) : { kind: request.kind, at: at, parentId: request.parentId };
  else entry = request.sessionId === undefined ? boardError(BoardErrorCode.FieldMissing, { field: "session" }) : { kind: request.kind, at: at, sessionId: request.sessionId };
  if ("code" in entry) return { error: entry };
  appendLedgerEntry(ledgerDir, taskId, entry);
  return { taskId: taskId };
}
