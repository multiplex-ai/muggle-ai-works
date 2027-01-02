// The List: see every task and find the ones that matter.
import { accountChips, bucketChip, copyableCommand, deliverableChip, escapeHtml, statusBadge, timeAgo, traceBlock } from "./format.mjs";

/** The filters a fresh List starts with. */
export const EMPTY_FILTERS = { text: "", status: "all", bucket: "all", account: "all", isArchiveShown: false };

/**
 * The tasks the List shows: the snapshot's order (what needs the user first),
 * narrowed by status, bucket, account and text; finished and long-idle tasks
 * stay hidden until the archive is shown.
 */
export function filterTasks(snapshot, filters) {
  const text = filters.text.trim().toLowerCase();
  return snapshot.tasks.filter((task) => {
    if (!filters.isArchiveShown && task.isArchived) return false;
    if (filters.status !== "all" && task.status !== filters.status) return false;
    if (filters.bucket !== "all" && task.bucketId !== filters.bucket) return false;
    if (filters.account !== "all" && !task.accountIds.includes(filters.account)) return false;
    if (text === "") return true;
    const accounts = task.accountIds.map((accountId) => snapshot.accounts.find((account) => account.id === accountId)?.label ?? "");
    return [task.goal, ...task.deliverables.map((deliverable) => deliverable.title), ...accounts].join(" ").toLowerCase().includes(text);
  });
}

function optionsOf(entries, selected, anyLabel) {
  return [`<option value="all">${escapeHtml(anyLabel)}</option>`, ...entries.map((entry) => `<option value="${escapeHtml(entry.id)}"${entry.id === selected ? " selected" : ""}>${escapeHtml(entry.label)}</option>`)].join("");
}

/** The List's filter bar. */
export function renderListTools(snapshot, filters) {
  const buckets = snapshot.buckets.map((bucket) => ({ id: bucket.id, label: bucket.name }));
  return `<div class="tools">
    <input type="search" id="filter-text" data-filter="text" value="${escapeHtml(filters.text)}" placeholder="Filter by goal, deliverable or account" aria-label="Filter tasks">
    <select data-filter="status" aria-label="Status">${optionsOf(snapshot.vocabulary.statuses, filters.status, "Any status")}</select>
    <select data-filter="bucket" aria-label="Bucket">${optionsOf(buckets, filters.bucket, "Any bucket")}</select>
    <select data-filter="account" aria-label="Account">${optionsOf(snapshot.accounts, filters.account, "Any account")}</select>
    <button type="button" class="btn sm" data-action="toggle-archive" aria-pressed="${filters.isArchiveShown}" title="Show tasks finished more than a day ago or idle for a week">Show finished earlier</button>
  </div>`;
}

function rowOf(snapshot, task, isExpanded, nowMs) {
  const bucket = snapshot.buckets.find((candidate) => candidate.id === task.bucketId);
  const parent = task.parentId === undefined ? undefined : snapshot.tasks.find((candidate) => candidate.id === task.parentId);
  const subTasks = task.childIds.length === 0 ? "" : `<span>${task.childIds.length} sub-task${task.childIds.length === 1 ? "" : "s"}${task.hasSubTaskNeedingYou ? ' · <b class="needs-text">a sub-task needs you</b>' : ""}</span>`;
  const parentLine = parent === undefined ? "" : `<span>↳ sub-task of <button type="button" class="linkbtn" data-action="open-card" data-task="${escapeHtml(parent.id)}">${escapeHtml(parent.goal)}</button></span>`;
  return `<li class="row${task.status === "needs-you" ? " row-needs" : ""}" data-task-row="${escapeHtml(task.id)}">
    <div class="row-main">
      <button type="button" class="caret" data-action="toggle-trace" data-task="${escapeHtml(task.id)}" aria-expanded="${isExpanded}" aria-label="${isExpanded ? "Hide" : "Show"} trace">${isExpanded ? "▾" : "▸"}</button>
      ${statusBadge(snapshot.vocabulary, task.status)}<span class="title">${escapeHtml(task.goal)}</span>
    </div>
    <div class="meta">${bucketChip(bucket)}${accountChips(snapshot, task.accountIds)}<span>${escapeHtml(timeAgo(task.updatedAt, nowMs))}</span>${parentLine}${subTasks}</div>
    <div class="delivs">${task.deliverables.map((deliverable) => deliverableChip(snapshot.vocabulary, deliverable)).join("")}</div>
    ${isExpanded ? traceBlock(snapshot, task) : ""}
    <div class="acts"><button type="button" class="btn sm" data-action="open-card" data-task="${escapeHtml(task.id)}">Open card</button><button type="button" class="btn sm" data-action="show-in-graph" data-task="${escapeHtml(task.id)}">Show in graph</button></div>
  </li>`;
}

/** The List's summary line and rows. */
export function renderListRows(snapshot, filters, expandedIds, nowMs) {
  const tasks = filterTasks(snapshot, filters);
  const needsYouCount = tasks.filter((task) => task.status === "needs-you").length;
  const hiddenCount = filters.isArchiveShown ? 0 : snapshot.tasks.filter((task) => task.isArchived).length;
  const summary = `<div class="summary" id="list-summary">${tasks.length} task${tasks.length === 1 ? "" : "s"} · ${needsYouCount} need${needsYouCount === 1 ? "s" : ""} you · what needs attention first${hiddenCount > 0 ? ` · ${hiddenCount} finished earlier hidden` : ""}</div>`;
  if (tasks.length === 0) {
    const reason = snapshot.tasks.length === 0
      ? `Nothing to show yet. Tasks appear here on their own once an AI coding session runs on this machine. To add one yourself, run this in a terminal: ${copyableCommand('muggle board declare task --goal "Ship the CSV export"')}`
      : "No task matches these filters. Clear the filter text or pick Any status, bucket and account.";
    return `${summary}<ul class="rows"><li class="empty">${reason}</li></ul>`;
  }
  return `${summary}<ul class="rows">${tasks.map((task) => rowOf(snapshot, task, expandedIds.has(task.id), nowMs)).join("")}</ul>`;
}

