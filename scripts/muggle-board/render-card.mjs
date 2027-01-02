// The Card: inspect one task.
import { accountChips, bucketChip, copyableCommand, deliverableChip, entryOf, escapeHtml, statusBadge, timeAgo, traceBlock } from "./format.mjs";

const DECLARED_TASK_PREFIX = "task:";

/** Every task below `taskId`, at any depth: none of them can become its parent. */
export function descendantIdsOf(snapshot, taskId) {
  const descendants = new Set();
  const visit = (id) => {
    const task = snapshot.tasks.find((candidate) => candidate.id === id);
    for (const childId of task?.childIds ?? []) {
      if (descendants.has(childId)) continue;
      descendants.add(childId);
      visit(childId);
    }
  };
  visit(taskId);
  return descendants;
}

function linkedTaskLine(snapshot, label, task) {
  return `<div class="linked">${escapeHtml(label)}: <button type="button" class="linkbtn" data-action="open-card" data-task="${escapeHtml(task.id)}">${escapeHtml(task.goal)}</button> ${statusBadge(snapshot.vocabulary, task.status)}</div>`;
}

function noDeliverableText(taskId) {
  if (!taskId.startsWith(DECLARED_TASK_PREFIX)) {
    return `<p class="muted">Nothing delivered yet. Pull requests and specs from this task's sessions show up here on their own.</p>`;
  }
  const command = `muggle board declare milestone --task ${taskId.slice(DECLARED_TASK_PREFIX.length)} --title "Keys rotated" --state done`;
  return `<p class="muted">Nothing delivered yet. When this task reaches a step worth tracking, such as a key set or a job finished, record it from a terminal: ${copyableCommand(command)}</p>`;
}

/** One task's card, or where to go next when the task is gone. */
export function renderCard(snapshot, taskId, isTraceShown, nowMs) {
  const task = snapshot.tasks.find((candidate) => candidate.id === taskId);
  if (task === undefined) {
    return `<div class="pad card"><p class="empty">This task is no longer on the board: its sessions and slots are gone. Open the List to find what replaced it.</p><button type="button" class="btn" data-action="open-list">Open the List</button></div>`;
  }
  const excluded = descendantIdsOf(snapshot, task.id);
  const parentOptions = snapshot.tasks.filter((candidate) => candidate.id !== task.id && !excluded.has(candidate.id));
  const parent = task.parentId === undefined ? undefined : snapshot.tasks.find((candidate) => candidate.id === task.parentId);
  const children = task.childIds.map((childId) => snapshot.tasks.find((candidate) => candidate.id === childId)).filter((child) => child !== undefined);
  const bucketOptions = snapshot.buckets
    .map((bucket) => `<option value="${escapeHtml(bucket.id)}"${bucket.id === task.bucketId ? " selected" : ""}>${escapeHtml(bucket.name)} (${escapeHtml(entryOf(snapshot.vocabulary.behaviors, bucket.behavior).label)})</option>`)
    .join("");
  const parentSelect = [`<option value="">None: a top-level task</option>`, ...parentOptions.map((candidate) => `<option value="${escapeHtml(candidate.id)}"${candidate.id === task.parentId ? " selected" : ""}>${escapeHtml(candidate.goal)}</option>`)].join("");
  const deliverables = task.deliverables.length === 0
    ? noDeliverableText(task.id)
    : task.deliverables.map((deliverable) => `<div class="dline">${deliverableChip(snapshot.vocabulary, deliverable)}<span class="muted">${escapeHtml(timeAgo(deliverable.updatedAt, nowMs))}</span></div>`).join("");
  const linked = parent === undefined && children.length === 0
    ? ""
    : `<div class="sec"><h3>Linked tasks</h3>${parent === undefined ? "" : linkedTaskLine(snapshot, "Parent", parent)}${children.map((child) => linkedTaskLine(snapshot, "Sub-task", child)).join("")}</div>`;
  return `<div class="pad card" data-card-task="${escapeHtml(task.id)}">
    <h2 id="card-goal">${escapeHtml(task.goal)}</h2>
    <div>${statusBadge(snapshot.vocabulary, task.status)} <span class="muted">· updated ${escapeHtml(timeAgo(task.updatedAt, nowMs))}</span> ${bucketChip(snapshot.buckets.find((bucket) => bucket.id === task.bucketId))}</div>
    ${task.hasSubTaskNeedingYou ? '<p class="needs-text">A sub-task needs you.</p>' : ""}
    <div class="sec">
      <div class="field"><label for="card-bucket">Bucket</label><select id="card-bucket" data-action="set-bucket" data-task="${escapeHtml(task.id)}">${bucketOptions}</select></div>
      <div class="field"><label for="card-parent">Parent task</label><select id="card-parent" data-action="set-parent" data-task="${escapeHtml(task.id)}">${parentSelect}</select></div>
      <div class="field"><span class="field-label">Accounts</span>${accountChips(snapshot, task.accountIds) || '<span class="muted">none recorded</span>'}</div>
    </div>
    <div class="sec"><h3>Latest state of each deliverable</h3>${deliverables}</div>
    ${linked}
    <div class="sec">
      <button type="button" class="btn sm" data-action="show-in-graph" data-task="${escapeHtml(task.id)}">Show in graph</button>
      <button type="button" class="btn sm" data-action="toggle-trace" data-task="${escapeHtml(task.id)}" aria-expanded="${isTraceShown}">${isTraceShown ? "Hide trace" : "Show trace"}</button>
      ${isTraceShown ? traceBlock(snapshot, task) : ""}
    </div>
  </div>`;
}
