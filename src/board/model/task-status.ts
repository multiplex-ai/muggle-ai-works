import { COMPLETE_DELIVERABLE_STATES, FINISHED_DROP_OFF_MS, IDLE_ARCHIVE_MS, STALE_THRESHOLD_MS } from "../constants.js";
import { DeliverableState, SessionActivity, TaskStatus, type StatusInput } from "../types.js";

/**
 * A task's status from its sessions and deliverables, in the design's order:
 * an open decision, a failing E2E or a blocked session needs the user whatever
 * else holds; finished deliverables with no session still at work are done;
 * a session mid-turn is working; a failure is failed; a live watcher, an idle
 * session, or declarations alone within the stale threshold are waiting;
 * anything else is stale.
 */
export function deriveTaskStatus(input: StatusInput, nowMs: number): TaskStatus {
  const { sessions, deliverables } = input;
  if (input.hasOpenDecision) return TaskStatus.NeedsYou;
  if (deliverables.some((deliverable) => deliverable.state === DeliverableState.E2eFailing)) return TaskStatus.NeedsYou;
  if (sessions.some((session) => session.activity === SessionActivity.Blocked)) return TaskStatus.NeedsYou;
  const isRecent = nowMs - Date.parse(input.updatedAt) <= STALE_THRESHOLD_MS;
  const isWorking = isRecent && sessions.some((session) => session.activity === SessionActivity.Working);
  const isComplete = (state: DeliverableState): boolean => COMPLETE_DELIVERABLE_STATES.includes(state);
  const areDeliverablesDone =
    deliverables.length > 0
      ? deliverables.every((deliverable) => isComplete(deliverable.state) || deliverable.state === DeliverableState.Closed) && deliverables.some((deliverable) => isComplete(deliverable.state))
      : sessions.length > 0 && sessions.every((session) => session.activity === SessionActivity.Done);
  if (areDeliverablesDone && !isWorking) return TaskStatus.Done;
  if (isWorking) return TaskStatus.Working;
  const hasFailed =
    sessions.some((session) => session.activity === SessionActivity.Failed) ||
    deliverables.some((deliverable) => deliverable.state === DeliverableState.Failed) ||
    (deliverables.length > 0 && deliverables.every((deliverable) => deliverable.state === DeliverableState.Closed));
  if (hasFailed) return TaskStatus.Failed;
  // A task known only from its declarations waits on its next one until it ages past the threshold.
  const isWaiting = input.hasLiveWatcher || sessions.length === 0 || sessions.some((session) => session.activity === SessionActivity.Waiting);
  if (isRecent && isWaiting) return TaskStatus.Waiting;
  return TaskStatus.Stale;
}

/** Whether a task drops off the default view: finished over a day ago, or idle past the archive window. A task that needs the user never does. */
export function isTaskArchived(status: TaskStatus, updatedAt: string, nowMs: number): boolean {
  if (status === TaskStatus.NeedsYou) return false;
  const idleMs = nowMs - Date.parse(updatedAt);
  if (status === TaskStatus.Done || status === TaskStatus.Failed) return idleMs > FINISHED_DROP_OFF_MS;
  return idleMs > IDLE_ARCHIVE_MS;
}
