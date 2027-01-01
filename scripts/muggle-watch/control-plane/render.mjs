// Pure render functions for the muggle watch control plane: JSON in, HTML out.
// Every value from the API is escaped, so nothing it holds can become markup.

const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const SWITCH_VALUES = ["always", "ask", "never"];
const BYTES_PER_GB = 1024 ** 3;

/** The text with every HTML-significant character escaped. */
export function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

function shortId(id) {
  return id ? escapeHtml(String(id).slice(0, 8)) : "";
}

function section(id, title, body) {
  return `<section class="panel" aria-labelledby="${id}-title"><h2 id="${id}-title">${escapeHtml(title)}</h2>${body}</section>`;
}

function button(action, label, attributes = {}, isDisabled = false) {
  const dataAttributes = Object.entries(attributes)
    .map(([name, value]) => ` data-${name}="${escapeHtml(value)}"`)
    .join("");
  return `<button type="button" data-action="${action}"${dataAttributes}${isDisabled ? " disabled" : ""}>${escapeHtml(label)}</button>`;
}

/** The service panel: installed or not, last pass, and install / uninstall, which asks on the page before it acts. */
export function renderServicePanel(service, isTickRunning, isUninstallPending = false) {
  const freeGb = service.freeMemoryBytes === undefined ? "?" : (service.freeMemoryBytes / BYTES_PER_GB).toFixed(1);
  const rows = [
    ["Installed", service.isInstalled ? `yes (${escapeHtml(service.scheduler)})` : "no"],
    ["Platform", escapeHtml(service.platform)],
    ["Last pass", escapeHtml(service.lastTickAt ?? "never")],
    ["Version", escapeHtml(service.installedVersion ?? "unknown")],
    ["Free memory", `${freeGb} GB`],
  ]
    .map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`)
    .join("");
  const uninstallControl = isUninstallPending
    ? `<span class="confirm" role="alert">Uninstall the service? Its ledger and preferences are kept. ${button("uninstall-confirm", "Confirm uninstall")} ${button("uninstall-cancel", "Cancel")}</span>`
    : button("uninstall", "Uninstall service");
  const actions = service.isInstalled ? `${button("install", "Refresh service")} ${uninstallControl}` : button("install", "Install service");
  return section(
    "service",
    "Service",
    `<dl>${rows}</dl><p class="actions">${actions} ${button("tick", isTickRunning ? "Pass running" : "Run one tick now", {}, isTickRunning)}</p>`,
  );
}

/** The capability switches, each a choice of always / ask / never; only always runs it. */
export function renderCapabilitiesPanel(capabilities, lastSwitch) {
  const rows = capabilities
    .map((capability) => {
      const options = SWITCH_VALUES.map(
        (value) => `<option value="${value}"${value === capability.preferenceValue ? " selected" : ""}>${value}</option>`,
      ).join("");
      const changed =
        lastSwitch && lastSwitch.capability === capability.capability
          ? `<span class="change">${escapeHtml(lastSwitch.previousValue)} &rarr; ${escapeHtml(lastSwitch.resultingValue)}</span>`
          : "";
      return (
        `<tr><th scope="row">${escapeHtml(capability.label)}</th><td><code>${escapeHtml(capability.preferenceKey)}</code></td>` +
        `<td><label class="visually-hidden" for="switch-${escapeHtml(capability.capability)}">${escapeHtml(capability.label)}</label>` +
        `<select id="switch-${escapeHtml(capability.capability)}" data-action="switch" data-capability="${escapeHtml(capability.capability)}">${options}</select></td>` +
        `<td>${capability.isOn ? "on" : "off"} ${changed}</td></tr>`
      );
    })
    .join("");
  return section(
    "capabilities",
    "Capabilities",
    `<table><caption>Only <code>always</code> runs a capability in the scheduled pass.</caption>` +
      `<thead><tr><th scope="col">Capability</th><th scope="col">Preference</th><th scope="col">Value</th><th scope="col">State</th></tr></thead><tbody>${rows}</tbody></table>`,
  );
}

/** The sessions table, with restart now and the keep-down toggle. */
export function renderSessionsPanel(sessions) {
  if (sessions.length === 0) return section("sessions", "Sessions", "<p>No Claude sessions in the last pass.</p>");
  const rows = sessions
    .map((session) => {
      const isRestartable = session.isBackground && session.activity !== "busy" && !session.isKeptDown;
      return (
        `<tr><th scope="row">${escapeHtml(session.name ?? "(unnamed)")}</th><td><code>${shortId(session.shortId ?? session.sessionId)}</code></td>` +
        `<td><span class="activity activity-${escapeHtml(session.activity)}">${escapeHtml(session.activity)}</span></td>` +
        `<td>${session.health === undefined ? "?" : `<span class="health health-${escapeHtml(session.health)}">${escapeHtml(session.health)}</span> <span class="health-reason">${escapeHtml(session.healthReason)}</span>`}</td>` +
        `<td>${session.isRemoteControlLinked ? "yes" : "no"}</td>` +
        `<td>${session.isTitleMatching === undefined ? "?" : session.isTitleMatching ? "yes" : "no"}</td>` +
        `<td>${escapeHtml(session.lastRestartAt ?? "")}</td>` +
        `<td>${button("restart", "Restart now", { session: session.shortId ?? session.sessionId }, !isRestartable)}</td>` +
        `<td><label><input type="checkbox" data-action="keep-down" data-session="${escapeHtml(session.shortId ?? session.sessionId)}"${session.isKeptDown ? " checked" : ""}> keep down</label></td></tr>`
      );
    })
    .join("");
  return section(
    "sessions",
    "Sessions",
    `<table><thead><tr><th scope="col">Name</th><th scope="col">Id</th><th scope="col">State</th><th scope="col">Health</th><th scope="col">RC linked</th>` +
      `<th scope="col">Title matches</th><th scope="col">Last restart</th><th scope="col">Restart</th><th scope="col">Keep down</th></tr></thead><tbody>${rows}</tbody></table>`,
  );
}

/** Watched and unwatched pull requests, with arm under owner where an owner is known. */
export function renderPullRequestsPanel(pullRequests) {
  if (pullRequests.length === 0) return section("pull-requests", "Pull requests", "<p>No pull requests in the last pass.</p>");
  const rows = pullRequests
    .map(
      (pr) =>
        `<tr><th scope="row"><a href="${escapeHtml(pr.url)}" rel="noreferrer">${escapeHtml(pr.repo)}#${escapeHtml(pr.number)}</a></th>` +
        `<td>${escapeHtml(pr.watchState)}</td><td><code>${shortId(pr.ownerSessionId)}</code></td>` +
        `<td>${escapeHtml(pr.armAction ?? "")} ${escapeHtml(pr.reason ?? "")}</td>` +
        `<td>${pr.isArmable ? button("arm", "Arm under owner", { url: pr.url }) : ""}</td></tr>`,
    )
    .join("");
  return section(
    "pull-requests",
    "Pull requests",
    `<table><thead><tr><th scope="col">Pull request</th><th scope="col">Watch</th><th scope="col">Owner</th><th scope="col">Last decision</th><th scope="col">Action</th></tr></thead><tbody>${rows}</tbody></table>`,
  );
}

function participantName(participant) {
  const name = participant.sessionName ?? participant.label ?? participant.checkoutDir ?? `pid ${participant.pids.join(",")}`;
  return `${escapeHtml(name)}${participant.sessionId ? ` <code>${shortId(participant.sessionId)}</code>` : ""}`;
}

/** The local E2E slot: holder, since, running or idle, waiters and queue. */
export function renderLocalE2ePanel(localE2e) {
  if (!localE2e) return section("local-e2e", "Local E2E", "<p>Not read yet.</p>");
  if (!localE2e.holder) {
    return section("local-e2e", "Local E2E", `<p>Free. ${localE2e.waiters.length} waiting, ${localE2e.queueLength} queued. Observed ${escapeHtml(localE2e.observedAt)}.</p>`);
  }
  const holder = localE2e.holder;
  const waiters = [...localE2e.waiters, ...localE2e.queue].map((participant) => `<li>${participantName(participant)}</li>`).join("");
  return section(
    "local-e2e",
    "Local E2E",
    `<dl><dt>Holder</dt><dd>${participantName(holder)}</dd><dt>Since</dt><dd>${escapeHtml(holder.since)}</dd>` +
      `<dt>State</dt><dd><span class="activity activity-${escapeHtml(localE2e.activity)}">${escapeHtml(localE2e.activity)}</span>` +
      `${localE2e.isOccupiedIdle ? ' <strong class="warning">occupied idle</strong>' : ""}</dd>` +
      `<dt>Waiters</dt><dd>${localE2e.waiters.length}</dd><dt>Queue</dt><dd>${localE2e.queueLength}</dd></dl>` +
      (waiters === "" ? "" : `<ul aria-label="Waiting">${waiters}</ul>`),
  );
}

/** The isolation audit: roots, programs, environment, how each layer is enforced, recent refusals. */
export function renderAuditPanel(audit) {
  const roots = audit.roots.map((root) => `<li><code>${escapeHtml(root.path)}</code> ${escapeHtml(root.purpose)}, ${escapeHtml(root.access)}</li>`).join("");
  const layers = audit.confinement
    .map((row) => `<tr><th scope="row">${escapeHtml(row.layer)}</th><td>${escapeHtml(row.level)}</td><td>${escapeHtml(row.detail)}</td></tr>`)
    .join("");
  const refusals =
    audit.refusals.length === 0
      ? "<p>No refusals recorded.</p>"
      : `<ul>${audit.refusals.map((refusal) => `<li>${escapeHtml(refusal.at)} ${escapeHtml(refusal.kind)} <code>${escapeHtml(refusal.subject)}</code> ${escapeHtml(refusal.detail)}</li>`).join("")}</ul>`;
  return section(
    "audit",
    "Isolation audit",
    `<h3>Roots</h3><ul>${roots}</ul><h3>Programs</h3><p>${audit.executables.map((name) => `<code>${escapeHtml(name)}</code>`).join(" ")}</p>` +
      `<h3>Confinement</h3><table><thead><tr><th scope="col">Layer</th><th scope="col">Level</th><th scope="col">Detail</th></tr></thead><tbody>${layers}</tbody></table>` +
      `<h3>Outside the guard</h3><ul>${audit.unguardedSteps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ul>` +
      `<h3>Recent refusals</h3>${refusals}`,
  );
}

/** The newest events, filterable by kind. */
export function renderEventsPanel(events, eventKinds, selectedKind) {
  const options = ['<option value="">all kinds</option>', ...eventKinds.map((kind) => `<option value="${escapeHtml(kind)}"${kind === selectedKind ? " selected" : ""}>${escapeHtml(kind)}</option>`)].join("");
  const rows = [...events]
    .reverse()
    .map(
      (event) =>
        `<tr><td>${escapeHtml(event.at)}</td><td>${escapeHtml(event.kind)}</td><td>${escapeHtml(event.source ?? "tick")}</td><td>${escapeHtml(event.subject ?? "")}</td><td>${escapeHtml(event.message ?? "")}</td></tr>`,
    )
    .join("");
  return section(
    "events",
    "Events",
    `<p><label for="event-kind">Kind</label> <select id="event-kind" data-action="filter-events">${options}</select></p>` +
      `<table><thead><tr><th scope="col">At</th><th scope="col">Kind</th><th scope="col">Source</th><th scope="col">Subject</th><th scope="col">Message</th></tr></thead><tbody>${rows}</tbody></table>`,
  );
}

/** Every panel, in page order. */
export function renderOverview(overview, lastSwitch, selectedKind, isUninstallPending = false) {
  return [
    renderServicePanel(overview.service, overview.isTickRunning, isUninstallPending),
    renderCapabilitiesPanel(overview.capabilities, lastSwitch),
    renderSessionsPanel(overview.sessions),
    renderPullRequestsPanel(overview.pullRequests),
    `<div id="local-e2e-panel">${renderLocalE2ePanel(overview.localE2e)}</div>`,
    renderAuditPanel(overview.audit),
    renderEventsPanel(overview.events, overview.eventKinds, selectedKind),
  ].join("");
}
