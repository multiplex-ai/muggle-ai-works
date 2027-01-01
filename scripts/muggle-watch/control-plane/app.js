import { renderLocalE2ePanel, renderOverview } from "./render.mjs";

const API = "/api/v1";
const TOKEN_HEADER = "x-muggle-watch-token";
const LOCAL_E2E_POLL_MS = 5000;
const OVERVIEW_POLL_MS = 30000;
const { document } = globalThis;

const token = document.querySelector('meta[name="muggle-watch-token"]').getAttribute("content");
const panels = document.getElementById("panels");
const statusLine = document.getElementById("status");
let lastSwitch;
let selectedKind = "";
// Removing the service asks on the page itself, never through a browser dialog.
let isUninstallPending = false;

// Every change is sent as JSON, with an empty object when it carries no fields: the server takes no other body.
async function callApi(method, path, body) {
  const isChange = method !== "GET";
  const response = await fetch(`${API}${path}`, {
    method: method,
    headers: { [TOKEN_HEADER]: token, ...(isChange ? { "Content-Type": "application/json" } : {}) },
    body: isChange ? JSON.stringify(body ?? {}) : undefined,
    credentials: "same-origin",
  });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error ?? `HTTP ${response.status}`);
  return answer;
}

function showStatus(message) {
  statusLine.textContent = message;
}

async function refreshOverview() {
  const overview = await callApi("GET", `/overview${selectedKind ? `?kind=${encodeURIComponent(selectedKind)}` : ""}`);
  panels.innerHTML = renderOverview(overview, lastSwitch, selectedKind, isUninstallPending);
}

async function refreshLocalE2e() {
  const panel = document.getElementById("local-e2e-panel");
  if (panel) panel.innerHTML = renderLocalE2ePanel(await callApi("GET", "/local-e2e"));
}

async function act(method, path, body) {
  try {
    const outcome = await callApi(method, path, body);
    if (outcome.switched) lastSwitch = outcome.switched;
    showStatus(outcome.message);
  } catch (error) {
    showStatus(error.message);
  }
  await refreshOverview().catch((error) => showStatus(error.message));
}

panels.addEventListener("click", (event) => {
  const target = event.target.closest("button[data-action]");
  if (!target) return;
  const action = target.dataset.action;
  if (action === "install") void act("POST", "/service/install");
  if (action === "uninstall" || action === "uninstall-cancel") {
    isUninstallPending = action === "uninstall";
    void refreshOverview().catch((error) => showStatus(error.message));
  }
  if (action === "uninstall-confirm") {
    isUninstallPending = false;
    void act("POST", "/service/uninstall", { confirm: true });
  }
  if (action === "tick") void act("POST", "/tick");
  if (action === "restart") void act("POST", "/sessions/restart", { sessionId: target.dataset.session });
  if (action === "arm") void act("POST", "/pull-requests/arm", { url: target.dataset.url });
});

panels.addEventListener("change", (event) => {
  const target = event.target;
  const action = target.dataset.action;
  if (action === "switch") void act("POST", "/capabilities", { capability: target.dataset.capability, value: target.value });
  if (action === "keep-down") void act("POST", "/sessions/keep-down", { sessionId: target.dataset.session, isKeptDown: target.checked });
  if (action === "filter-events") {
    selectedKind = target.value;
    void refreshOverview().catch((error) => showStatus(error.message));
  }
});

document.getElementById("stop").addEventListener("click", () => {
  void callApi("POST", "/shutdown", {}).then(() => showStatus("Stopped. Close this tab."), (error) => showStatus(error.message));
});

refreshOverview().catch((error) => showStatus(error.message));
setInterval(() => void refreshLocalE2e().catch((error) => showStatus(error.message)), LOCAL_E2E_POLL_MS);
setInterval(() => void refreshOverview().catch((error) => showStatus(error.message)), OVERVIEW_POLL_MS);
