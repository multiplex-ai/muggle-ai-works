// Boots one component window: polls the board, renders it, and turns the user's gestures into API calls.
import { createBoardApi } from "./api.mjs";
import { pageTextOf } from "./errors.mjs";
import { escapeHtml } from "./format.mjs";
import { fitView, graphPlacements, notePlacements, ZONE, ZOOM, zoneAt, zoneRects } from "./geometry.mjs";
import { bucketTasksOf, renderBucketsCanvas } from "./render-buckets.mjs";
import { renderCard } from "./render-card.mjs";
import { graphTasksOf, renderGraphFrame, renderGraphScene } from "./render-graph.mjs";
import { EMPTY_FILTERS, renderListRows, renderListTools } from "./render-list.mjs";

const POLL_MS = 3000;
const TOAST_MS = 5200;
const MAX_TOASTS = 4;
const DRAG_THRESHOLD_PX = 3;
const KEY_STEP_PX = 24;
const KEY_STEP_LARGE_PX = 96;
const KEY_GAP_SKIP_LIMIT = 4;
const TYPED_INPUT_TYPES = new Set(["text", "search"]);
const ARROW_STEPS = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };
const WINDOW_FEATURES = {
  list: "popup,width=440,height=720",
  buckets: "popup,width=800,height=760",
  card: "popup,width=420,height=680",
};
const PIN_SIZE = { width: 420, height: 640 };
const { document, location } = globalThis;

const root = document.getElementById("board-root");
const main = document.getElementById("board-main");
const statusLine = document.getElementById("board-status");
const toasts = document.getElementById("toasts");
const graphDialog = document.getElementById("graph-dialog");
const graphHost = document.getElementById("graph-host");
const component = document.body.dataset.component;
const cardTaskId = new URLSearchParams(location.search).get("task") ?? undefined;
const isFixture = document.getElementById("mode-banner") !== null;
const api = createBoardApi(document.querySelector('meta[name="muggle-board-token"]').getAttribute("content"));

const view = {
  snapshot: undefined,
  filters: { ...EMPTY_FILTERS },
  expandedIds: new Set(),
  graphView: undefined,
  graphDrags: {},
  focusedTaskId: undefined,
  bucketRects: [],
  isRenderDeferred: false,
  isPolling: false,
  pollTimer: undefined,
};

function showStatus(message) {
  statusLine.textContent = message;
}

// Positions, sizes and bucket colors ride in data attributes, because the page's policy allows no inline style.
function applyDynamicStyles(container) {
  for (const element of container.querySelectorAll("[data-color]")) element.style.setProperty("--c", element.dataset.color);
  for (const element of container.querySelectorAll("[data-x]")) {
    element.style.left = `${element.dataset.x}px`;
    element.style.top = `${element.dataset.y}px`;
    if (element.dataset.width !== undefined) element.style.width = `${element.dataset.width}px`;
    if (element.dataset.height !== undefined) element.style.height = `${element.dataset.height}px`;
  }
  for (const element of container.querySelectorAll("[data-height]:not([data-x])")) element.style.height = `${element.dataset.height}px`;
}

function openWindow(path, name, features) {
  globalThis.open(path, name, features);
}

function openCard(taskId) {
  openWindow(`/card?task=${encodeURIComponent(taskId)}`, `muggle-board-card-${taskId.replace(/[^a-zA-Z0-9]/g, "-")}`, WINDOW_FEATURES.card);
}

function isEditingIn(container) {
  const active = root.ownerDocument.activeElement;
  // Only typing defers a redraw: a picker's change is complete the moment it fires.
  return active !== null && container.contains(active) && active.tagName === "INPUT" && TYPED_INPUT_TYPES.has(active.type);
}

function renderHeader() {
  const buttons = [];
  if (component !== "list") buttons.push('<button type="button" class="btn" data-action="open-list">List</button>');
  if (component === "list" || component === "card") buttons.push('<button type="button" class="btn" data-action="open-graph">Graph</button>');
  if (component !== "buckets") buttons.push('<button type="button" class="btn" data-action="open-buckets">Buckets</button>');
  if ("documentPictureInPicture" in globalThis) buttons.push('<button type="button" class="btn" data-action="pin" title="Keep this window on top of the others">Pin on top</button>');
  if ("Notification" in globalThis && globalThis.Notification.permission === "default") buttons.push('<button type="button" class="btn" data-action="allow-notifications">Allow notifications</button>');
  if (isFixture) buttons.push('<button type="button" class="btn primary" data-action="simulate">Simulate an update</button>');
  document.getElementById("board-nav").innerHTML = buttons.join("");
}

function renderList() {
  const tools = document.getElementById("list-tools");
  if (!isEditingIn(tools)) tools.innerHTML = renderListTools(view.snapshot, view.filters);
  const rows = document.getElementById("list-rows");
  rows.innerHTML = renderListRows(view.snapshot, view.filters, view.expandedIds, Date.now());
  applyDynamicStyles(rows);
}

function renderBuckets() {
  const tasks = bucketTasksOf(view.snapshot);
  view.bucketRects = zoneRects(view.snapshot.buckets, (bucketId) => tasks.filter((task) => task.bucketId === bucketId).length);
  const placements = notePlacements(tasks, view.snapshot.positions.buckets, (bucketId) => view.bucketRects.find((rect) => rect.bucketId === bucketId));
  main.innerHTML = renderBucketsCanvas(view.snapshot, view.bucketRects, placements);
  applyDynamicStyles(main);
}

function drawGraph() {
  const svg = root.querySelector("#graph-svg");
  if (svg === null || view.snapshot === undefined) return;
  const tasks = graphTasksOf(view.snapshot);
  const placements = { ...graphPlacements(tasks, view.snapshot.positions.graph), ...view.graphDrags };
  if (view.graphView === undefined) view.graphView = fitView(placements, svg.clientWidth || 700, svg.clientHeight || 460);
  svg.innerHTML = renderGraphScene(view.snapshot, tasks, placements, view.graphView, view.focusedTaskId);
  applyDynamicStyles(svg);
}

function render() {
  if (view.snapshot === undefined) return;
  if ((component === "buckets" || component === "card") && isEditingIn(main)) {
    view.isRenderDeferred = true;
    return;
  }
  view.isRenderDeferred = false;
  const focusedItem = root.ownerDocument.activeElement?.closest?.("[data-note], [data-node]");
  const focusedItemId = focusedItem?.dataset.note ?? focusedItem?.dataset.node;
  if (component === "list") renderList();
  if (component === "card") {
    main.innerHTML = renderCard(view.snapshot, cardTaskId, view.expandedIds.has(cardTaskId), Date.now());
    applyDynamicStyles(main);
    const task = view.snapshot.tasks.find((candidate) => candidate.id === cardTaskId);
    document.title = task === undefined ? document.title : `${task.goal} · Card`;
  }
  if (component === "buckets") renderBuckets();
  drawGraph();
  // A redraw replaces the elements; keyboard users keep their place on the item they were moving.
  if (focusedItemId !== undefined) focusItem(focusedItemId);
}

function focusItem(itemId) {
  [...root.querySelectorAll("[data-note], [data-node]")].find((element) => (element.dataset.note ?? element.dataset.node) === itemId)?.focus();
}

function toast(title, detail, color) {
  const element = document.createElement("div");
  element.className = "toast";
  element.style.setProperty("--c", color);
  element.innerHTML = `<b>${escapeHtml(title)}</b><small>${escapeHtml(detail)}</small>`;
  toasts.append(element);
  setTimeout(() => element.remove(), TOAST_MS);
  while (toasts.children.length > MAX_TOASTS) toasts.firstChild.remove();
}

function announce(notice) {
  const bucket = view.snapshot?.buckets.find((candidate) => candidate.id === notice.bucketId);
  toast(notice.title, `${notice.detail}${bucket === undefined ? "" : ` · ${bucket.name}`}`, bucket?.color ?? "#2b59c3");
  // A minimized window still tells the user; a tag lets the same notice from two windows collapse into one.
  if ("Notification" in globalThis && globalThis.Notification.permission === "granted" && document.visibilityState !== "visible") {
    new globalThis.Notification(notice.title, { body: notice.detail, tag: `${notice.taskId}:${notice.detail}` });
  }
}

async function poll() {
  if (view.isPolling) return;
  view.isPolling = true;
  clearTimeout(view.pollTimer);
  try {
    const refresh = await api.refresh(view.snapshot?.revision);
    if (!refresh.isUnchanged) {
      view.snapshot = refresh.snapshot;
      render();
    }
    for (const notice of refresh.notices) announce(notice);
    if (statusLine.dataset.kind === "error") {
      statusLine.dataset.kind = "";
      showStatus("");
    }
  } catch (error) {
    statusLine.dataset.kind = "error";
    showStatus(pageTextOf(error));
  } finally {
    view.isPolling = false;
    view.pollTimer = setTimeout(poll, POLL_MS);
  }
}

async function act(change, doneMessage) {
  try {
    await change();
    if (doneMessage !== undefined) showStatus(doneMessage);
  } catch (error) {
    showStatus(`Not saved. ${pageTextOf(error)}`);
  }
  await poll();
}

function openGraph(taskId) {
  view.focusedTaskId = taskId;
  if (component === "graph") {
    drawGraph();
    return;
  }
  if (!graphDialog.open) {
    graphHost.innerHTML = renderGraphFrame();
    graphDialog.showModal();
    view.graphView = undefined;
  }
  drawGraph();
  if (taskId === undefined || view.graphView === undefined) return;
  const placement = { ...graphPlacements(graphTasksOf(view.snapshot), view.snapshot.positions.graph), ...view.graphDrags }[taskId];
  if (placement !== undefined) {
    view.graphView = { k: 1, x: 140 - placement.x, y: 120 - placement.y };
    drawGraph();
  }
}

async function pinOnTop() {
  const pinned = await globalThis.documentPictureInPicture.requestWindow(PIN_SIZE);
  const stylesheet = pinned.document.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = new URL("/board.css", location.href).href;
  pinned.document.head.append(stylesheet);
  pinned.document.title = document.title;
  pinned.document.body.dataset.component = component;
  pinned.document.body.classList.add("pinned");
  pinned.document.body.append(root);
  pinned.addEventListener("pagehide", () => document.body.append(root));
}

root.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (target === null || target.tagName === "SELECT" || target.tagName === "INPUT") return;
  const taskId = target.dataset.task;
  const action = target.dataset.action;
  if (action === "open-card") openCard(taskId);
  if (action === "open-list") openWindow("/", "muggle-board-list", WINDOW_FEATURES.list);
  if (action === "open-buckets") openWindow("/buckets", "muggle-board-buckets", WINDOW_FEATURES.buckets);
  if (action === "open-graph") openGraph(undefined);
  if (action === "show-in-graph") openGraph(taskId);
  if (action === "close-graph") graphDialog.close();
  if (action === "toggle-trace") {
    if (view.expandedIds.has(taskId)) view.expandedIds.delete(taskId);
    else view.expandedIds.add(taskId);
    render();
  }
  if (action === "toggle-archive") {
    view.filters.isArchiveShown = !view.filters.isArchiveShown;
    render();
  }
  if (action === "copy-command") {
    void globalThis.navigator.clipboard
      .writeText(target.dataset.copy)
      .then(() => showStatus("Command copied"))
      .catch(() => showStatus("Could not copy; select the command and copy it instead"));
  }
  if (action === "copy") {
    void globalThis.navigator.clipboard
      .writeText(target.dataset.copy)
      .then(() => showStatus("Session record path copied"))
      .catch(() => showStatus(`Could not copy; the session record is at ${target.dataset.copy}`));
  }
  if (action === "pin") void pinOnTop().catch((error) => showStatus(`Could not pin this window: ${error.message}`));
  if (action === "allow-notifications") void globalThis.Notification.requestPermission().then(renderHeader);
  if (action === "simulate") void act(async () => showStatus((await api.advanceFixture()).description));
  if (action === "new-bucket") void act(() => api.createBucket({ name: `New bucket ${view.snapshot.buckets.length}` }), "Bucket created");
  if (action === "delete-bucket") void act(() => api.deleteBucket(target.dataset.bucket), "Bucket deleted; its tasks are back in Unsorted");
  if (action === "zoom-in" || action === "zoom-out" || action === "fit") {
    if (action === "fit") view.graphView = undefined;
    else view.graphView.k = Math.min(ZOOM.max, Math.max(ZOOM.min, action === "zoom-in" ? view.graphView.k * ZOOM.step : view.graphView.k / ZOOM.step));
    drawGraph();
  }
});

root.addEventListener("change", (event) => {
  const target = event.target;
  const filter = target.dataset.filter;
  if (filter !== undefined && filter !== "text") {
    view.filters[filter] = target.value;
    renderList();
    return;
  }
  const bucketId = target.dataset.bucket;
  if (target.dataset.action === "bucket-name") void act(() => api.updateBucket(bucketId, { name: target.value }), "Bucket renamed");
  if (target.dataset.action === "bucket-color") void act(() => api.updateBucket(bucketId, { color: target.value }), "Bucket recolored");
  if (target.dataset.action === "bucket-behavior") void act(() => api.updateBucket(bucketId, { behavior: target.value }), "Notification behavior saved");
  if (target.dataset.action === "set-bucket") void act(() => api.moveTask(target.dataset.task, target.value), "Moved to another bucket");
  if (target.dataset.action === "set-parent") void act(() => api.linkParent(target.dataset.task, target.value === "" ? null : target.value), target.value === "" ? "Unlinked from its parent" : "Linked under its parent");
});

root.addEventListener("input", (event) => {
  if (event.target.dataset.filter !== "text") return;
  view.filters.text = event.target.value;
  renderList();
});

root.addEventListener("focusout", () => {
  if (view.isRenderDeferred) setTimeout(render, 0);
});

// Sticky notes on the buckets canvas: drag anywhere; dropping in another bucket moves the task there.
root.addEventListener("pointerdown", (event) => {
  const note = event.target.closest(".note");
  if (note === null || event.button > 0) return;
  const canvas = root.querySelector("#buckets-canvas");
  const start = { x: Number(note.dataset.x), y: Number(note.dataset.y) };
  const pointerStart = { x: event.clientX, y: event.clientY };
  let dropAt;
  note.setPointerCapture(event.pointerId);
  note.classList.add("drag");
  const move = (moveEvent) => {
    dropAt = {
      x: Math.min(Math.max(0, start.x + moveEvent.clientX - pointerStart.x), canvas.clientWidth - ZONE.noteWidth),
      y: Math.min(Math.max(0, start.y + moveEvent.clientY - pointerStart.y), canvas.clientHeight - ZONE.noteHeight),
    };
    note.style.left = `${dropAt.x}px`;
    note.style.top = `${dropAt.y}px`;
  };
  const up = () => {
    note.removeEventListener("pointermove", move);
    note.removeEventListener("pointerup", up);
    note.classList.remove("drag");
    if (dropAt === undefined || Math.abs(dropAt.x - start.x) + Math.abs(dropAt.y - start.y) < DRAG_THRESHOLD_PX) return;
    dropNote(note.dataset.note, dropAt);
  };
  note.addEventListener("pointermove", move);
  note.addEventListener("pointerup", up);
});

root.addEventListener("dblclick", (event) => {
  const note = event.target.closest(".note");
  if (note !== null) openCard(note.dataset.note);
});

// A note lands where it was dropped: inside its own bucket it keeps that spot, inside another it moves the task there.
function centerOf(notePosition) {
  return { x: notePosition.x + ZONE.noteWidth / 2, y: notePosition.y + ZONE.noteHeight / 2 };
}

function dropNote(taskId, dropAt) {
  const zone = zoneAt(view.bucketRects, centerOf(dropAt));
  if (zone === undefined) {
    render();
    return;
  }
  const placement = { x: dropAt.x - zone.x, y: dropAt.y - zone.y };
  const task = view.snapshot.tasks.find((candidate) => candidate.id === taskId);
  const bucket = view.snapshot.buckets.find((candidate) => candidate.id === zone.bucketId);
  if (task?.bucketId === zone.bucketId) void act(() => api.placeTask("buckets", taskId, placement), "Position saved");
  else void act(() => api.moveTask(taskId, zone.bucketId, placement), `Moved to ${bucket?.name ?? "another bucket"}`);
}

// Arrow keys do what a drag does, for anyone not using a mouse: move a note or a graph node, or pan the graph.
function moveWithKeys(event, step) {
  const distance = event.shiftKey ? KEY_STEP_LARGE_PX : KEY_STEP_PX;
  const note = event.target.closest("[data-note]");
  if (note !== null) {
    const canvas = root.querySelector("#buckets-canvas");
    const dropAtAfter = (steps) => ({
      x: Math.min(Math.max(0, Number(note.dataset.x) + step.x * distance * steps), canvas.clientWidth - ZONE.noteWidth),
      y: Math.min(Math.max(0, Number(note.dataset.y) + step.y * distance * steps), canvas.clientHeight - ZONE.noteHeight),
    });
    // A press that would leave the note in the gap between buckets carries on to the next bucket instead of stalling.
    let steps = 1;
    while (steps < KEY_GAP_SKIP_LIMIT && zoneAt(view.bucketRects, centerOf(dropAtAfter(steps))) === undefined) steps += 1;
    dropNote(note.dataset.note, dropAtAfter(steps));
    return;
  }
  if (view.graphView === undefined) return;
  const node = event.target.closest("[data-node]");
  if (node !== null) {
    const nodeId = node.dataset.node;
    const start = { ...graphPlacements(graphTasksOf(view.snapshot), view.snapshot.positions.graph), ...view.graphDrags }[nodeId];
    view.graphDrags[nodeId] = { x: start.x + (step.x * distance) / view.graphView.k, y: start.y + (step.y * distance) / view.graphView.k };
    drawGraph();
    focusItem(nodeId);
    void act(() => api.placeTask("graph", nodeId, view.graphDrags[nodeId]));
    return;
  }
  if (event.target.closest("#graph-svg") !== null) {
    view.graphView.x -= step.x * distance;
    view.graphView.y -= step.y * distance;
    drawGraph();
  }
}

root.addEventListener("keydown", (event) => {
  const focusable = event.target.closest("[data-note], [data-node]");
  if (focusable !== null && event.key === "Enter") openCard(focusable.dataset.note ?? focusable.dataset.node);
  const step = ARROW_STEPS[event.key];
  if (step === undefined || event.target.closest("[data-note], [data-node], #graph-svg") === null) return;
  event.preventDefault();
  moveWithKeys(event, step);
});

// Graph canvas: drag a node to place it, drag the background to pan, scroll to zoom, click a node for its card.
root.addEventListener("pointerdown", (event) => {
  const svg = event.target.closest("#graph-svg");
  if (svg === null || view.graphView === undefined) return;
  const node = event.target.closest("[data-node]");
  const pointerStart = { x: event.clientX, y: event.clientY };
  const graphView = view.graphView;
  svg.setPointerCapture(event.pointerId);
  let hasMoved = false;
  const nodeId = node?.dataset.node;
  const nodeStart = nodeId === undefined ? undefined : { ...graphPlacements(graphTasksOf(view.snapshot), view.snapshot.positions.graph), ...view.graphDrags }[nodeId];
  const viewStart = { x: graphView.x, y: graphView.y };
  const move = (moveEvent) => {
    const deltaX = moveEvent.clientX - pointerStart.x;
    const deltaY = moveEvent.clientY - pointerStart.y;
    if (Math.abs(deltaX) + Math.abs(deltaY) > DRAG_THRESHOLD_PX) hasMoved = true;
    if (nodeStart !== undefined) view.graphDrags[nodeId] = { x: nodeStart.x + deltaX / graphView.k, y: nodeStart.y + deltaY / graphView.k };
    else {
      graphView.x = viewStart.x + deltaX;
      graphView.y = viewStart.y + deltaY;
    }
    drawGraph();
  };
  const up = () => {
    svg.removeEventListener("pointermove", move);
    svg.removeEventListener("pointerup", up);
    if (nodeId === undefined) return;
    if (!hasMoved) openCard(nodeId);
    else void act(() => api.placeTask("graph", nodeId, view.graphDrags[nodeId]));
  };
  svg.addEventListener("pointermove", move);
  svg.addEventListener("pointerup", up);
});

root.addEventListener(
  "wheel",
  (event) => {
    if (event.target.closest("#graph-svg") === null || view.graphView === undefined) return;
    event.preventDefault();
    view.graphView.k = Math.min(ZOOM.max, Math.max(ZOOM.min, view.graphView.k * (event.deltaY < 0 ? 1.08 : 1 / 1.08)));
    drawGraph();
  },
  { passive: false },
);

function mount() {
  renderHeader();
  if (component === "list") main.innerHTML = '<div id="list-tools"></div><div id="list-rows"></div>';
  if (component === "graph") main.innerHTML = renderGraphFrame();
  graphDialog.addEventListener("close", () => {
    graphHost.innerHTML = "";
    view.graphView = component === "graph" ? view.graphView : undefined;
  });
  void poll();
}

mount();
