// The Graph: how tasks and sub-tasks relate, and where work is stuck.
import { entryOf, escapeHtml } from "./format.mjs";
import { NODE } from "./geometry.mjs";

/** The tasks the graph shows: those the default view shows, plus the parents their links need. */
export function graphTasksOf(snapshot) {
  const shown = new Map(snapshot.tasks.filter((task) => !task.isArchived).map((task) => [task.id, task]));
  for (const task of [...shown.values()]) {
    for (let parentId = task.parentId; parentId !== undefined && !shown.has(parentId); ) {
      const parent = snapshot.tasks.find((candidate) => candidate.id === parentId);
      if (parent === undefined) break;
      shown.set(parent.id, parent);
      parentId = parent.parentId;
    }
  }
  return [...shown.values()];
}

function shortened(text, length) {
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

/**
 * The graph's SVG content: parent-to-sub-task edges, then one node per task,
 * filled by its bucket's color and marked with its status; a parent whose
 * sub-task needs the user gets a dashed ring. Colors are applied from
 * `data-color` after rendering.
 */
export function renderGraphScene(snapshot, tasks, placements, view, focusedTaskId) {
  const shownIds = new Set(tasks.map((task) => task.id));
  const edges = tasks
    .filter((task) => task.parentId !== undefined && shownIds.has(task.parentId) && placements[task.id] && placements[task.parentId])
    .map((task) => {
      const from = placements[task.parentId];
      const to = placements[task.id];
      const x1 = from.x + NODE.width / 2;
      const y1 = from.y + NODE.height;
      const x2 = to.x + NODE.width / 2;
      const y2 = to.y;
      const middleY = (y1 + y2) / 2;
      return `<path class="gedge" d="M${x1},${y1} C${x1},${middleY} ${x2},${middleY} ${x2},${y2}" marker-end="url(#graph-arrow)"/>`;
    })
    .join("");
  const nodes = tasks
    .filter((task) => placements[task.id] !== undefined)
    .map((task) => {
      const point = placements[task.id];
      const bucket = snapshot.buckets.find((candidate) => candidate.id === task.bucketId);
      const status = entryOf(snapshot.vocabulary.statuses, task.status);
      const classes = ["gnode", task.status === "needs-you" ? "gnode-needs" : "", task.id === focusedTaskId ? "gnode-focus" : ""].filter(Boolean).join(" ");
      const accounts = task.accountIds.length === 0 ? "" : `${task.accountIds.length} acct · `;
      return `<g class="${classes}" data-node="${escapeHtml(task.id)}" data-color="${escapeHtml(bucket?.color ?? "#7a7a80")}" transform="translate(${point.x},${point.y})" tabindex="0" role="button" aria-label="${escapeHtml(`${task.goal}, ${status.label}, ${bucket?.name ?? ""}`)}">
        <title>${escapeHtml(`${task.goal} · ${status.label} · ${bucket?.name ?? ""}`)}</title>
        ${task.hasSubTaskNeedingYou ? `<rect class="gring" x="-5" y="-5" width="${NODE.width + 10}" height="${NODE.height + 10}" rx="12"/>` : ""}
        <rect class="gbox" width="${NODE.width}" height="${NODE.height}" rx="9"/>
        <text x="10" y="22" class="gtitle">${escapeHtml(shortened(task.goal, 24))}</text>
        <text x="10" y="42" class="gstat stat-${escapeHtml(task.status)}">${escapeHtml(`${status.glyph ?? ""} ${status.label}`)}</text>
        <text x="${NODE.width - 10}" y="42" class="gmeta" text-anchor="end">${escapeHtml(`${accounts}${shortened(bucket?.name ?? "", 12)}`)}</text>
        ${task.hasSubTaskNeedingYou ? `<text x="10" y="${NODE.height + 18}" class="gneeds">↳ a sub-task needs you</text>` : ""}
      </g>`;
    })
    .join("");
  return `<defs><marker id="graph-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="garrow"/></marker></defs>
    <g class="gscene" transform="translate(${view.x + 24},${view.y + 36}) scale(${view.k})">${edges}${nodes}</g>`;
}

/** The graph's frame: zoom controls, the canvas and how to use it. */
export function renderGraphFrame() {
  return `<div class="gwrap">
    <div class="gtools"><button type="button" class="btn sm" data-action="zoom-in" aria-label="Zoom in">+ Zoom</button><button type="button" class="btn sm" data-action="zoom-out" aria-label="Zoom out">− Zoom</button><button type="button" class="btn sm" data-action="fit">Fit</button></div>
    <svg class="gsvg" id="graph-svg" tabindex="0" role="application" aria-label="Graph of tasks and their sub-tasks. Arrow keys pan; on a focused node they move it."></svg>
    <div class="legend">Drag a node anywhere, drag the background to pan, scroll to zoom; arrow keys do the same. Click a node for its card; link or unlink a sub-task from its card.</div>
  </div>`;
}
