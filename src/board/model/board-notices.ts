import { BOARD_VOCABULARY, COMPLETE_DELIVERABLE_STATES, FAILED_DELIVERABLE_STATES } from "../constants.js";
import { NotificationBehavior, TaskStatus, type BoardNotice, type BoardSnapshot, type BoardTask, type Bucket } from "../types.js";

function labelOf(entries: Array<{ id: string; label: string }>, id: string): string {
  return entries.find((entry) => entry.id === id)?.label ?? id;
}

function isFullyDone(taskId: string, tasksById: Map<string, BoardTask>, seen: Set<string> = new Set()): boolean {
  if (seen.has(taskId)) return true;
  const task = tasksById.get(taskId);
  if (task === undefined || task.status !== TaskStatus.Done) return false;
  seen.add(taskId);
  return task.childIds.every((childId) => isFullyDone(childId, tasksById, seen));
}

/**
 * What the user hears about between two snapshots, by each task's bucket:
 * closely followed tasks on any deliverable or status change, key-milestone
 * tasks when a deliverable completes or fails or the task comes to need the
 * user, fully-completed tasks only when the task and every sub-task are done.
 * A task new since `previous` notifies nothing.
 *
 * Output shape: `[{ taskId: "slot:csv-export", bucketId: "now", title: "CSV export", detail: "export#12: merged" }]`
 */
export function noticesBetween(previous: BoardSnapshot, next: BoardSnapshot): BoardNotice[] {
  const previousTasks = new Map(previous.tasks.map((task) => [task.id, task]));
  const nextTasks = new Map(next.tasks.map((task) => [task.id, task]));
  const bucketsById = new Map<string, Bucket>(next.buckets.map((bucket) => [bucket.id, bucket]));
  const notices: BoardNotice[] = [];
  for (const task of next.tasks) {
    const before = previousTasks.get(task.id);
    const bucket = bucketsById.get(task.bucketId);
    if (before === undefined || bucket === undefined) continue;
    const notice = (detail: string): BoardNotice => ({ taskId: task.id, bucketId: bucket.id, title: task.goal, detail: detail });
    if (bucket.behavior === NotificationBehavior.FullyCompleted) {
      if (isFullyDone(task.id, nextTasks) && !isFullyDone(task.id, previousTasks)) notices.push(notice("The task and all its sub-tasks are done"));
      continue;
    }
    const isClose = bucket.behavior === NotificationBehavior.CloselyFollow;
    for (const deliverable of task.deliverables) {
      const earlier = before.deliverables.find((candidate) => candidate.id === deliverable.id);
      if (earlier?.state === deliverable.state) continue;
      const isKey = COMPLETE_DELIVERABLE_STATES.includes(deliverable.state) || FAILED_DELIVERABLE_STATES.includes(deliverable.state);
      if (isClose || isKey) notices.push(notice(`${deliverable.title}: ${labelOf(BOARD_VOCABULARY.deliverableStates, deliverable.state)}`));
    }
    if (before.status === task.status) continue;
    if (isClose || task.status === TaskStatus.NeedsYou) notices.push(notice(`Now ${labelOf(BOARD_VOCABULARY.statuses, task.status).toLowerCase()}`));
  }
  return notices;
}
