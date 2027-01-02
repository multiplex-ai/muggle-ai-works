// Shared pieces every component renders: escaping, labels from the snapshot's vocabulary, and the small chips.

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Escape text for HTML content and attribute values. */
export function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

/** The vocabulary entry for `id` in one of the snapshot's lists, or a bare entry naming the id. */
export function entryOf(entries, id) {
  return entries.find((entry) => entry.id === id) ?? { id: id, label: id };
}

/** How long ago an ISO time was, in the words a glance needs. */
export function timeAgo(isoTime, nowMs) {
  const elapsedMs = Math.max(0, nowMs - Date.parse(isoTime));
  if (elapsedMs < MINUTE_MS) return "just now";
  if (elapsedMs < HOUR_MS) return `${Math.floor(elapsedMs / MINUTE_MS)}m ago`;
  if (elapsedMs < DAY_MS) return `${Math.floor(elapsedMs / HOUR_MS)}h ago`;
  return `${Math.floor(elapsedMs / DAY_MS)}d ago`;
}

/** Whether a link can be opened from the page: only web addresses can; a local path is shown to copy. */
export function isWebLink(link) {
  return typeof link === "string" && /^https?:\/\//.test(link);
}

/** The status badge: glyph and label, colored by status. */
export function statusBadge(vocabulary, status) {
  const entry = entryOf(vocabulary.statuses, status);
  return `<span class="stat stat-${escapeHtml(status)}"><span aria-hidden="true">${escapeHtml(entry.glyph ?? "")}</span>${escapeHtml(entry.label)}</span>`;
}

/** A bucket's chip: its color dot and name. The color is applied from `data-color` after rendering. */
export function bucketChip(bucket) {
  if (bucket === undefined) return "";
  return `<span class="chip"><span class="dot" data-color="${escapeHtml(bucket.color)}"></span>${escapeHtml(bucket.name)}</span>`;
}

/** The chips naming the accounts a task's sessions ran under. */
export function accountChips(snapshot, accountIds) {
  return accountIds
    .map((accountId) => snapshot.accounts.find((account) => account.id === accountId))
    .filter((account) => account !== undefined)
    .map((account) => `<span class="chip chip-account">${escapeHtml(account.label)}</span>`)
    .join("");
}

/** One deliverable at its latest state; a web link opens the thing itself in a new tab. */
export function deliverableChip(vocabulary, deliverable) {
  const kind = entryOf(vocabulary.kinds, deliverable.kind);
  const state = entryOf(vocabulary.deliverableStates, deliverable.state);
  const body = `<span class="dv-kind">${escapeHtml(kind.label)}</span><span class="dv-title">${escapeHtml(deliverable.title)}</span><span class="dv-state">${escapeHtml(state.label)}</span>`;
  const title = `${kind.label}: ${deliverable.title}, ${state.label}`;
  if (isWebLink(deliverable.link)) {
    return `<a class="dv tone-${escapeHtml(state.tone ?? "pend")}" href="${escapeHtml(deliverable.link)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(title)}">${body}</a>`;
  }
  return `<span class="dv tone-${escapeHtml(state.tone ?? "pend")}" title="${escapeHtml(title)}">${body}</span>`;
}

/** A task's trace: each session with its account and recorded events, and a way to reach the session's own record. */
export function traceBlock(snapshot, task) {
  if (task.sessions.length === 0) return `<div class="trace"><p class="muted">No session recorded for this task; it is known from its declarations.</p></div>`;
  const sessions = task.sessions
    .map((session) => {
      const account = snapshot.accounts.find((candidate) => candidate.id === session.accountId);
      const record = session.link === undefined ? "" : isWebLink(session.link)
        ? `<a href="${escapeHtml(session.link)}" target="_blank" rel="noopener noreferrer">Open session</a>`
        : `<button type="button" class="linkbtn" data-action="copy" data-copy="${escapeHtml(session.link)}" title="${escapeHtml(session.link)}">Copy session record path</button>`;
      const events = session.events.map((event) => `<li>${escapeHtml(event.text)}</li>`).join("");
      return `<div class="trace-session"><b>${escapeHtml(session.name)}</b> <span class="muted">· ${escapeHtml(session.activity)}${account === undefined ? "" : ` · ${escapeHtml(account.label)}`}</span> ${record}${events === "" ? "" : `<ul>${events}</ul>`}</div>`;
    })
    .join("");
  return `<div class="trace"><h4>Trace</h4>${sessions}</div>`;
}

/** A terminal command shown as text the user can select, with a button that copies it. */
export function copyableCommand(command) {
  return `<span class="cmd"><code>${escapeHtml(command)}</code><button type="button" class="btn sm" data-action="copy-command" data-copy="${escapeHtml(command)}">Copy</button></span>`;
}
