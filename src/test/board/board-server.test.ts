import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { boardErrorBody, describeBoardError } from "../../board/board-error.js";
import { boardFixtureDirOf, boardFixturePathsOf, seedBoardFixture } from "../../board/fixture/fixture-home.js";
import { handleBoardApiRequest } from "../../board/server/board-api.js";
import { loadBoardPageFiles, startBoardServer } from "../../board/server/board-server.js";
import { BOARD_TOKEN_COOKIE_NAME, BOARD_TOKEN_HEADER_NAME } from "../../board/server/constants.js";
import { createBoardService } from "../../board/service/board-service.js";
import { BoardErrorCode, BoardMode, type BoardService } from "../../board/types.js";
import type { RunningControlPlane } from "../../watch/control-plane/types.js";
import { sendHttp as send } from "../watch/control-plane/control-plane-fixtures.js";

const PAGE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "scripts", "muggle-board");
const TOKEN = "board-test-token-0123456789abcdefghijkl";
const authorized = { [BOARD_TOKEN_HEADER_NAME]: TOKEN, Cookie: `${BOARD_TOKEN_COOKIE_NAME}=${TOKEN}` };
const running: RunningControlPlane[] = [];
const createdDirs: string[] = [];

afterEach(async () => {
  for (const server of running.splice(0)) await server.stop();
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixtureService(): { service: BoardService; advance: () => unknown } {
  const fixtureDir = boardFixtureDirOf(mkdtempSync(join(tmpdir(), "board-server-")));
  createdDirs.push(fixtureDir);
  const fixture = seedBoardFixture(fixtureDir);
  return { service: createBoardService({ paths: boardFixturePathsOf(fixtureDir), mode: BoardMode.Fixture, now: Date.now }), advance: fixture.advance };
}

async function start(mode: BoardMode = BoardMode.Fixture, idleTimeoutMs = 60_000): Promise<RunningControlPlane> {
  const { service, advance } = fixtureService();
  const server = await startBoardServer({
    service: service,
    mode: mode,
    pageFiles: loadBoardPageFiles(PAGE_DIR),
    idleTimeoutMs: idleTimeoutMs,
    token: TOKEN,
    ...(mode === BoardMode.Fixture ? { advanceFixture: advance as () => never } : {}),
  });
  running.push(server);
  return server;
}

function postJson(port: number, path: string, body: unknown, headers: Record<string, string> = authorized) {
  return send(port, { method: "POST", path: path, headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

describe("board server", () => {
  it("trades the printed token for a cookie and serves each component page from the template", async () => {
    const server = await start();
    const landing = await send(server.port, { path: `/graph?token=${TOKEN}&task=x` });
    expect(landing.status).toBe(303);
    expect(landing.headers.location).toBe("/graph?task=x");
    expect(String(landing.headers["set-cookie"])).toContain(`${BOARD_TOKEN_COOKIE_NAME}=${TOKEN}; HttpOnly; SameSite=Strict`);
    const page = await send(server.port, { path: "/buckets", headers: { Cookie: `${BOARD_TOKEN_COOKIE_NAME}=${TOKEN}` } });
    expect(page.status).toBe(200);
    expect(page.body).toContain('data-component="buckets"');
    expect(page.body).toContain("Workstream Board · Buckets (FIXTURE)");
    expect(page.body).toContain('id="mode-banner"');
    expect(page.body).not.toContain("__MUGGLE_BOARD_");
    expect(page.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(page.headers["x-muggle-board-mode"]).toBe("fixture");
    const script = await send(server.port, { path: "/render-list.mjs", headers: { Cookie: `${BOARD_TOKEN_COOKIE_NAME}=${TOKEN}` } });
    expect(script.headers["content-type"]).toContain("text/javascript");
  });

  it("refuses a foreign host or origin, a missing token, an unknown file and a non-GET page request with a coded body", async () => {
    const server = await start();
    const refusalOf = async (request: Parameters<typeof send>[1]) => {
      const answer = await send(server.port, request);
      return { status: answer.status, body: JSON.parse(answer.body) as unknown };
    };
    expect(await refusalOf({ path: "/", headers: { Host: "evil.example:80" } })).toEqual({ status: 421, body: boardErrorBody(BoardErrorCode.WrongHost) });
    expect(await refusalOf({ path: "/", headers: { Origin: "https://evil.example" } })).toEqual({ status: 403, body: boardErrorBody(BoardErrorCode.WrongOrigin) });
    expect((await send(server.port, { path: "/" })).status).toBe(401);
    expect(await refusalOf({ path: "/api/v1/board" })).toEqual({ status: 401, body: boardErrorBody(BoardErrorCode.TokenRequired) });
    expect(await refusalOf({ path: "/index.html", headers: authorized })).toEqual({ status: 404, body: boardErrorBody(BoardErrorCode.RouteNotFound, { path: "/index.html" }) });
    expect(await refusalOf({ method: "DELETE", path: "/", headers: authorized })).toEqual({ status: 405, body: boardErrorBody(BoardErrorCode.MethodNotAllowed, { method: "DELETE" }) });
    expect(await refusalOf({ method: "POST", path: "/api/v1/buckets", headers: authorized, body: "x" })).toEqual({ status: 415, body: boardErrorBody(BoardErrorCode.BodyNotJson) });
    expect(await refusalOf({ method: "POST", path: "/api/v1/buckets", headers: { ...authorized, "Content-Type": "application/json" }, body: "{" })).toEqual({
      status: 400,
      body: boardErrorBody(BoardErrorCode.BodyUnreadable),
    });
  });

  it("answers the board read, the organizing changes, the fixture's sample updates, and shutdown", async () => {
    const server = await start();
    const board = JSON.parse((await send(server.port, { path: "/api/v1/board", headers: authorized })).body);
    expect(board.snapshot.tasks.length).toBeGreaterThan(5);
    const unchanged = JSON.parse((await send(server.port, { path: `/api/v1/board?since=${board.snapshot.revision}`, headers: authorized })).body);
    expect(unchanged).toEqual({ isUnchanged: true, notices: [] });
    const created = await postJson(server.port, "/api/v1/buckets", { name: "Later", behavior: "fully-completed" });
    expect(created.status).toBe(200);
    const bucketId = JSON.parse(created.body).bucketId;
    expect((await postJson(server.port, "/api/v1/buckets/update", { bucketId: bucketId, name: "Someday", color: "#abcdef" })).status).toBe(200);
    expect((await postJson(server.port, "/api/v1/tasks/bucket", { taskId: "task:rotate-keys", bucketId: bucketId, x: 10, y: 70 })).status).toBe(200);
    expect((await postJson(server.port, "/api/v1/tasks/position", { taskId: "task:rotate-keys", component: "graph", x: 1, y: 2 })).status).toBe(200);
    expect((await postJson(server.port, "/api/v1/tasks/parent", { taskId: "task:rotate-keys", parentId: null })).status).toBe(200);
    expect((await postJson(server.port, "/api/v1/buckets/delete", { bucketId: bucketId })).status).toBe(200);
    const advanced = JSON.parse((await postJson(server.port, "/api/v1/fixture/advance", {})).body);
    expect(advanced).toMatchObject({ isDone: true, remainingSteps: 3 });
    const stopped = await postJson(server.port, "/api/v1/shutdown", {});
    expect(JSON.parse(stopped.body)).toEqual({ isDone: true });
    running.splice(0);
  });

  it("stops by itself once idle", async () => {
    const server = await start(BoardMode.Live, 50);
    await server.closed;
    running.splice(0);
  });
});

describe("board API", () => {
  const { service } = fixtureService();
  const post = (path: string, body: unknown) => handleBoardApiRequest({ method: "POST", path: `/api/v1${path}`, query: new URLSearchParams(), body: body }, service);

  it("validates every change before it reaches the service", () => {
    expect(post("/buckets", {}).status).toBe(400);
    expect(post("/buckets", { name: "x", behavior: "loud" }).status).toBe(400);
    expect(post("/buckets/update", { name: "x" }).status).toBe(400);
    expect(post("/buckets/update", { bucketId: "missing", name: "x" }).status).toBe(400);
    expect(post("/buckets/delete", {}).status).toBe(400);
    expect(post("/tasks/bucket", { bucketId: "unsorted" })).toEqual({ status: 400, body: boardErrorBody(BoardErrorCode.FieldMissing, { field: "taskId" }) });
    expect(post("/tasks/bucket", { taskId: "task:rotate-keys" }).status).toBe(400);
    expect(post("/tasks/position", { taskId: "task:rotate-keys", component: "list", x: 1, y: 1 }).status).toBe(400);
    expect(post("/tasks/parent", { taskId: "task:rotate-keys", parentId: 3 }).status).toBe(400);
    expect(post("/tasks/elsewhere", { taskId: "task:rotate-keys" })).toEqual({ status: 404, body: boardErrorBody(BoardErrorCode.RouteNotFound, { path: "/api/v1/tasks/elsewhere" }) });
    expect(post("/fixture/advance", {})).toEqual({ status: 404, body: boardErrorBody(BoardErrorCode.FixtureOnly) });
    expect(post("/buckets", "not an object").status).toBe(400);
    expect(handleBoardApiRequest({ method: "PUT", path: "/api/v1/board", query: new URLSearchParams(), body: undefined }, service).status).toBe(404);
  });

  it("answers a service failure with the internal code and keeps the failure's text off the page", () => {
    const failing = { ...service, createBucket: () => { throw new Error("disk full"); } } as BoardService;
    const stderrWrite = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const answer = handleBoardApiRequest({ method: "POST", path: "/api/v1/buckets", query: new URLSearchParams(), body: { name: "x" } }, failing);
    expect(answer).toEqual({ status: 500, body: boardErrorBody(BoardErrorCode.Internal) });
    expect(JSON.stringify(answer.body)).not.toContain("disk full");
    expect(String(stderrWrite.mock.calls[0]?.[0])).toContain("disk full");
    stderrWrite.mockRestore();
  });

  it("describes every refusal code for the terminal from its facts", () => {
    expect(describeBoardError({ code: BoardErrorCode.BucketNotFound, facts: { bucketId: "b-1" } })).toBe("there is no bucket b-1");
    expect(describeBoardError({ code: BoardErrorCode.FieldMissing, facts: {} })).toBe("the {field} is missing");
    for (const code of Object.values(BoardErrorCode)) expect(describeBoardError({ code: code, facts: {} })).not.toBe("");
  });
});
