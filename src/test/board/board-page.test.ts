import { dirname, join } from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { beforeAll, describe, expect, it } from "vitest";
import { BOARD_VOCABULARY, UNSORTED_BUCKET } from "../../board/constants.js";
import { BoardMode, DeliverableKind, DeliverableState, NotificationBehavior, SessionActivity, TaskStatus, type BoardSnapshot, type BoardTask } from "../../board/types.js";
import { WorkSessionAgent } from "../../watch/types.js";
import { minutesAgo, TEST_NOW_MS, testDeliverable } from "./board-fixtures.js";

const PAGE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "scripts", "muggle-board");
type PageModule = Record<string, (...args: never[]) => unknown> & Record<string, unknown>;
const modules: Record<string, PageModule> = {};

beforeAll(async () => {
  for (const name of ["format", "geometry", "render-list", "render-card", "render-graph", "render-buckets", "api", "errors"]) {
    modules[name] = (await import(pathToFileURL(join(PAGE_DIR, `${name}.mjs`)).href)) as PageModule;
  }
});

function call<T>(moduleName: string, exportName: string, ...args: unknown[]): T {
  return (modules[moduleName][exportName] as (...values: unknown[]) => T)(...args);
}

function task(id: string, fields: Partial<BoardTask> = {}): BoardTask {
  return {
    id: id,
    goal: `Goal ${id}`,
    status: TaskStatus.Working,
    childIds: [],
    bucketId: UNSORTED_BUCKET.id,
    accountIds: [],
    sessions: [],
    deliverables: [],
    updatedAt: minutesAgo(5),
    hasSubTaskNeedingYou: false,
    isArchived: false,
    ...fields,
  };
}

const NOW_BUCKET = { id: "now", name: "Now", color: "#d9542b", behavior: NotificationBehavior.CloselyFollow, isUnsorted: false };
const session = { sessionId: "s1", agent: WorkSessionAgent.Claude, accountId: "acct", name: "Build session", activity: SessionActivity.Working, updatedAt: minutesAgo(1), link: "C:\\jobs\\a\\state.json", events: [{ at: minutesAgo(1), text: "PR <opened>" }] };
const snapshot: BoardSnapshot = {
  revision: "r1",
  generatedAt: minutesAgo(0),
  mode: BoardMode.Live,
  buckets: [UNSORTED_BUCKET, NOW_BUCKET],
  accounts: [{ id: "acct", agent: WorkSessionAgent.Claude, label: "Claude · me@example.com" }],
  positions: { graph: { child: { x: 500, y: 500 } }, buckets: { parent: { x: 20, y: 100 } } },
  vocabulary: BOARD_VOCABULARY,
  tasks: [
    task("child", { status: TaskStatus.NeedsYou, parentId: "parent", bucketId: "now", goal: "<script>alert(1)</script>", deliverables: [{ ...testDeliverable(DeliverableKind.PullRequest, DeliverableState.E2eFailing, "r#7"), link: "https://github.com/o/r/pull/7" }] }),
    task("parent", { childIds: ["child"], hasSubTaskNeedingYou: true, accountIds: ["acct"], sessions: [session], deliverables: [testDeliverable(DeliverableKind.Milestone, DeliverableState.Pending, "Keys rotated")] }),
    task("old", { status: TaskStatus.Done, isArchived: true, goal: "Old finished work" }),
  ],
};

describe("format", () => {
  it("escapes, ages and links", () => {
    expect(call("format", "escapeHtml", `<a href="x">'&`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;");
    expect(call("format", "timeAgo", minutesAgo(0), TEST_NOW_MS)).toBe("just now");
    expect(call("format", "timeAgo", minutesAgo(5), TEST_NOW_MS)).toBe("5m ago");
    expect(call("format", "timeAgo", minutesAgo(125), TEST_NOW_MS)).toBe("2h ago");
    expect(call("format", "timeAgo", minutesAgo(3000), TEST_NOW_MS)).toBe("2d ago");
    expect(call("format", "isWebLink", "https://x")).toBe(true);
    expect(call("format", "isWebLink", "C:\\x")).toBe(false);
    expect(call("format", "entryOf", [], "missing")).toEqual({ id: "missing", label: "missing" });
    expect(call<string>("format", "deliverableChip", BOARD_VOCABULARY, testDeliverable(DeliverableKind.Spec, DeliverableState.Drafting, "Spec"))).toMatch(/^<span class="dv tone-pend"/);
    expect(call<string>("format", "traceBlock", snapshot, task("bare"))).toContain("known from its declarations");
    const trace = call<string>("format", "traceBlock", snapshot, snapshot.tasks[1]);
    expect(trace).toContain('data-action="copy"');
    expect(trace).toContain("PR &lt;opened&gt;");
    expect(call<string>("format", "traceBlock", snapshot, task("web", { sessions: [{ ...session, link: "https://claude.ai/x", accountId: undefined }] }))).toContain("Open session");
    expect(call("format", "bucketChip", undefined)).toBe("");
  });
});

describe("List", () => {
  it("filters by status, bucket, account and text, and hides the archive until asked", () => {
    const filters = modules["render-list"].EMPTY_FILTERS as Record<string, unknown>;
    const ids = (extra: Record<string, unknown>) => call<BoardTask[]>("render-list", "filterTasks", snapshot, { ...filters, ...extra }).map((found) => found.id);
    expect(ids({})).toEqual(["child", "parent"]);
    expect(ids({ isArchiveShown: true })).toEqual(["child", "parent", "old"]);
    expect(ids({ status: "needs-you" })).toEqual(["child"]);
    expect(ids({ bucket: "now" })).toEqual(["child"]);
    expect(ids({ account: "acct" })).toEqual(["parent"]);
    expect(ids({ text: "keys ROTATED" })).toEqual(["parent"]);
    expect(ids({ text: "me@example" })).toEqual(["parent"]);
  });

  it("renders rows with what needs the user marked, escaped goals, links, and the trace only when expanded", () => {
    const filters = modules["render-list"].EMPTY_FILTERS;
    const rows = call<string>("render-list", "renderListRows", snapshot, filters, new Set(["parent"]), TEST_NOW_MS);
    expect(rows).toContain("2 tasks · 1 needs you");
    expect(rows).toContain("1 finished earlier hidden");
    expect(rows).toContain('class="row row-needs"');
    expect(rows).toContain("&lt;script&gt;");
    expect(rows).not.toContain("<script>");
    expect(rows).toContain('href="https://github.com/o/r/pull/7"');
    expect(rows).toContain("a sub-task needs you");
    expect(rows).toContain("sub-task of");
    expect(rows.match(/class="trace"/g)).toHaveLength(1);
    expect(call<string>("render-list", "renderListRows", { ...snapshot, tasks: [] }, filters, new Set(), TEST_NOW_MS)).toContain('data-action="copy-command" data-copy="muggle board declare task --goal &quot;Ship the CSV export&quot;"');
    expect(call<string>("render-list", "renderListRows", snapshot, { ...(filters as object), text: "zzz" }, new Set(), TEST_NOW_MS)).toContain("No task matches these filters");
    const tools = call<string>("render-list", "renderListTools", snapshot, { ...(filters as object), status: "done" });
    expect(tools).toContain('<option value="done" selected>Done</option>');
    expect(tools).toContain("Claude · me@example.com");
  });
});

describe("Card", () => {
  it("shows one task's deliverables, links and pickers, never offering a descendant as parent", () => {
    const card = call<string>("render-card", "renderCard", snapshot, "parent", true, TEST_NOW_MS);
    expect(card).toContain("Latest state of each deliverable");
    expect(card).toContain("Sub-task:");
    expect(card).toContain("A sub-task needs you.");
    expect(card).toContain('class="trace"');
    expect(card).not.toContain('<option value="child"');
    expect(call<Set<string>>("render-card", "descendantIdsOf", snapshot, "parent")).toEqual(new Set(["child"]));
    const childCard = call<string>("render-card", "renderCard", snapshot, "child", false, TEST_NOW_MS);
    expect(childCard).toContain('<option value="parent" selected>');
    expect(childCard).toContain("Parent:");
    expect(call<string>("render-card", "renderCard", snapshot, "old", false, TEST_NOW_MS)).toContain("show up here on their own");
    const declared = { ...snapshot, tasks: [task("task:keys")] };
    expect(call<string>("render-card", "renderCard", declared, "task:keys", false, TEST_NOW_MS)).toContain('data-copy="muggle board declare milestone --task keys --title &quot;Keys rotated&quot; --state done"');
    expect(call<string>("render-card", "renderCard", snapshot, "gone", false, TEST_NOW_MS)).toContain("no longer on the board");
  });
});

describe("Buckets and Graph", () => {
  it("lays out areas that grow with their notes, keeps saved notes inside, and finds the area under a point", () => {
    const rects = call<Array<{ bucketId: string; x: number; y: number; height: number }>>("geometry", "zoneRects", [...snapshot.buckets, { ...NOW_BUCKET, id: "third" }], (bucketId: string) => (bucketId === "now" ? 9 : 1));
    expect(rects.map((rect) => [rect.bucketId, rect.x, rect.y])).toEqual([["unsorted", 16, 16], ["now", 372, 16], ["third", 16, 16 + rects[0].height + 16]]);
    expect(rects[1].height).toBeGreaterThan(290);
    const rectOf = (bucketId: string) => rects.find((rect) => rect.bucketId === bucketId);
    const placements = call<Record<string, { x: number; y: number }>>("geometry", "notePlacements", [task("a"), task("b"), task("c", { bucketId: "missing" })], { a: { x: -50, y: 9999 } }, rectOf);
    expect(placements.a).toEqual({ x: 0, y: rects[0].height - 70 });
    expect(placements.b).toEqual({ x: 12, y: 62 });
    expect(placements.c).toBeUndefined();
    expect(call<{ bucketId: string }>("geometry", "zoneAt", rects, { x: 400, y: 100 }).bucketId).toBe("now");
    expect(call("geometry", "zoneAt", rects, { x: 5000, y: 5000 })).toBeUndefined();
    const canvas = call<string>("render-buckets", "renderBucketsCanvas", snapshot, rects, { child: { x: 12, y: 62 }, parent: { x: 20, y: 100 } });
    expect(canvas).toContain('data-zone="now"');
    expect(canvas).toContain('data-note="child"');
    expect(canvas).toContain("note note-needs");
    expect(canvas).not.toContain('aria-label="Delete bucket Unsorted"');
    expect(canvas).toContain('aria-label="Delete bucket Now"');
    expect(call<BoardTask[]>("render-buckets", "bucketTasksOf", snapshot).map((found) => found.id)).toEqual(["child", "parent"]);
  });

  it("draws sub-tasks below their parent, honours saved positions, and marks what needs the user", () => {
    const tasks = call<BoardTask[]>("render-graph", "graphTasksOf", { ...snapshot, tasks: [snapshot.tasks[0], { ...snapshot.tasks[1], isArchived: true }] });
    expect(tasks.map((found) => found.id)).toEqual(["child", "parent"]);
    const placements = call<Record<string, { x: number; y: number }>>("geometry", "graphPlacements", tasks, {});
    expect(placements.child.y).toBeGreaterThan(placements.parent.y);
    expect(call<Record<string, { x: number }>>("geometry", "graphPlacements", tasks, { child: { x: 900, y: 9 } }).child).toEqual({ x: 900, y: 9 });
    const view = call<{ k: number }>("geometry", "fitView", placements, 700, 460);
    expect(view.k).toBeGreaterThan(0);
    expect(call("geometry", "fitView", {}, 700, 460)).toEqual({ x: 0, y: 0, k: 1 });
    const scene = call<string>("render-graph", "renderGraphScene", snapshot, tasks, placements, view, "parent");
    expect(scene).toContain('class="gedge"');
    expect(scene).toContain("gnode gnode-needs");
    expect(scene).toContain("gnode-focus");
    expect(scene).toContain('class="gring"');
    expect(scene).not.toContain("<script>");
    expect(call<string>("render-graph", "renderGraphFrame")).toContain('id="graph-svg"');
  });
});

describe("board API client", () => {
  it("sends the token with every call and JSON with every change, and raises the server's error", async () => {
    const sent: Array<{ url: string; init: { method: string; headers: Record<string, string>; body?: string } }> = [];
    const fakeFetch = async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
      sent.push({ url: url, init: init });
      const isRefused = url.endsWith("/buckets/delete");
      return { ok: !isRefused, status: isRefused ? 400 : 200, json: async () => (isRefused ? { error: { code: "unsorted-not-deletable", facts: {} } } : { isDone: true }) };
    };
    const api = call<Record<string, (...args: unknown[]) => Promise<unknown>>>("api", "createBoardApi", "tok", fakeFetch);
    await api.refresh("rev 1");
    await api.refresh(undefined);
    await api.createBucket({ name: "x" });
    await api.updateBucket("b", { name: "y" });
    await api.moveTask("t", "b", { x: 1, y: 2 });
    await api.moveTask("t", "b");
    await api.placeTask("graph", "t", { x: 3, y: 4 });
    await api.linkParent("t", null);
    await api.advanceFixture();
    await api.shutdown();
    await expect(api.deleteBucket("unsorted")).rejects.toMatchObject({ code: "unsorted-not-deletable", facts: {}, status: 400 });
    expect(sent[0]).toMatchObject({ url: "/api/v1/board?since=rev%201", init: { method: "GET", headers: { "x-muggle-board-token": "tok" } } });
    expect(sent[1].url).toBe("/api/v1/board");
    expect(sent[4].init).toMatchObject({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ taskId: "t", bucketId: "b", x: 1, y: 2 }) });
    expect(sent[7].init.body).toBe(JSON.stringify({ taskId: "t", parentId: null }));
  });
});

describe("page error text", () => {
  it("maps a refusal by its code and facts, never by message text", () => {
    const BoardRequestError = modules.errors.BoardRequestError as unknown as new (code: string, facts: object, status: number) => Error;
    expect(call<string>("errors", "pageTextOf", new BoardRequestError("name-too-long", { maxLength: 60 }, 400))).toBe("Names can be up to 60 characters.");
    expect(call<string>("errors", "pageTextOf", new BoardRequestError("something-new", {}, 400))).toBe("The board refused that change (something-new).");
    expect(call<string>("errors", "pageTextOf", new Error("name-too-long"))).toContain("not answering");
  });
});
