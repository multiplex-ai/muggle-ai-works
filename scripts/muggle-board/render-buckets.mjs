// Buckets: sort tasks into areas that mean something to the user.
import { entryOf, escapeHtml, statusBadge } from "./format.mjs";

/** The tasks placed on the buckets canvas: those the default view shows. */
export function bucketTasksOf(snapshot) {
  return snapshot.tasks.filter((task) => !task.isArchived);
}

function zoneOf(snapshot, bucket, rect, taskCount) {
  const behaviors = snapshot.vocabulary.behaviors
    .map((behavior) => `<option value="${escapeHtml(behavior.id)}"${behavior.id === bucket.behavior ? " selected" : ""}>${escapeHtml(behavior.label)}</option>`)
    .join("");
  const behavior = entryOf(snapshot.vocabulary.behaviors, bucket.behavior);
  const deleteButton = bucket.isUnsorted ? "" : `<button type="button" class="win-x" data-action="delete-bucket" data-bucket="${escapeHtml(bucket.id)}" aria-label="Delete bucket ${escapeHtml(bucket.name)}" title="Delete bucket">✕</button>`;
  return `<div class="zone" data-zone="${escapeHtml(bucket.id)}" data-color="${escapeHtml(bucket.color)}" data-x="${rect.x}" data-y="${rect.y}" data-width="${rect.width}" data-height="${rect.height}">
    <div class="zone-h">
      <input type="color" value="${escapeHtml(bucket.color)}" data-action="bucket-color" data-bucket="${escapeHtml(bucket.id)}" aria-label="Color for ${escapeHtml(bucket.name)}">
      <input type="text" value="${escapeHtml(bucket.name)}" data-action="bucket-name" data-bucket="${escapeHtml(bucket.id)}" aria-label="Name of bucket ${escapeHtml(bucket.name)}" maxlength="60">
      <select data-action="bucket-behavior" data-bucket="${escapeHtml(bucket.id)}" aria-label="Notification behavior for ${escapeHtml(bucket.name)}">${behaviors}</select>
      ${deleteButton}
    </div>
    <div class="zone-n">${taskCount} task${taskCount === 1 ? "" : "s"} · notifies on ${escapeHtml(behavior.hint ?? "")}</div>
  </div>`;
}

function noteOf(snapshot, task, bucket, rect, placement) {
  return `<div class="note${task.status === "needs-you" ? " note-needs" : ""}" data-note="${escapeHtml(task.id)}" data-color="${escapeHtml(bucket.color)}" data-x="${rect.x + placement.x}" data-y="${rect.y + placement.y}" tabindex="0" role="button" aria-label="${escapeHtml(task.goal)}" title="Drag anywhere, or move with the arrow keys; drop on another bucket to move it there. Double-click or Enter opens the card.">
    <b>${escapeHtml(task.goal)}</b>
    <span class="n-foot">${statusBadge(snapshot.vocabulary, task.status)}<span>${task.deliverables.length} deliverable${task.deliverables.length === 1 ? "" : "s"}</span></span>
  </div>`;
}

/**
 * The buckets canvas: every bucket as an area with its name, color and
 * notification behavior, and every task as a sticky note inside its bucket.
 * Positions and colors are applied from data attributes after rendering.
 */
export function renderBucketsCanvas(snapshot, rects, placements) {
  const tasks = bucketTasksOf(snapshot);
  const zones = snapshot.buckets
    .map((bucket) => {
      const rect = rects.find((candidate) => candidate.bucketId === bucket.id);
      return rect === undefined ? "" : zoneOf(snapshot, bucket, rect, tasks.filter((task) => task.bucketId === bucket.id).length);
    })
    .join("");
  const notes = tasks
    .map((task) => {
      const bucket = snapshot.buckets.find((candidate) => candidate.id === task.bucketId);
      const rect = rects.find((candidate) => candidate.bucketId === task.bucketId);
      const placement = placements[task.id];
      return bucket === undefined || rect === undefined || placement === undefined ? "" : noteOf(snapshot, task, bucket, rect, placement);
    })
    .join("");
  const height = Math.max(0, ...rects.map((rect) => rect.y + rect.height)) + 16;
  return `<div class="tools"><button type="button" class="btn sm" data-action="new-bucket">+ New bucket</button><span class="muted hint">Drag a note anywhere inside a bucket, or focus it and use the arrow keys. Dropping it on another bucket moves the task.</span></div>
    <div class="canvas" id="buckets-canvas" data-height="${height}">${zones}${notes}</div>`;
}
