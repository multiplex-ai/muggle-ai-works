import { existsSync } from "fs";
import { createServer } from "net";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BOARD_STATE_FILE_NAME } from "../../board/constants.js";
import { boardFixtureDirOf, boardFixturePathsOf } from "../../board/fixture/fixture-home.js";
import { appWindowCommand } from "../../board/server/app-window.js";
import { BoardComponent, DeliverableKind, LedgerEntryKind } from "../../board/types.js";
import { boardCommand, boardDeclareCommand, componentUrlOf, declarationRequestOf } from "../../cli/board.js";
import { DeclareKind } from "../../cli/board-types.js";

let stdout: string[];
let stderr: string[];

beforeEach(() => {
  stdout = [];
  stderr = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => stdout.push(String(chunk)) > 0);
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => stderr.push(String(chunk)) > 0);
  process.exitCode = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

function freePort(): Promise<number> {
  return new Promise((resolvePort) => {
    const probe = createServer();
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => resolvePort(typeof address === "object" && address !== null ? address.port : 0));
    });
  });
}

describe("muggle board flags", () => {
  it.each([
    [{ port: "5000" }, "apply only with --fixture"],
    [{ fixture: true, open: true }, "--allow-open"],
    [{ fixture: true, token: "short" }, "at least 32"],
    [{ view: "kanban" }, "--view is list"],
    [{ view: "card" }, "needs --task"],
    [{ fixture: true, port: "80" }, "--port takes"],
    [{ idleMinutes: "-1" }, "positive number"],
  ])("refuses %o", async (flags, message) => {
    await boardCommand(flags);
    expect(process.exitCode).toBe(1);
    expect(stderr.join("")).toContain(message);
  });

  it("opens the printed address on the named component", () => {
    expect(componentUrlOf("http://127.0.0.1:4000/?token=abc", BoardComponent.Card, "slot:x")).toBe("http://127.0.0.1:4000/card?token=abc&task=slot%3Ax");
    expect(componentUrlOf("http://127.0.0.1:4000/?token=abc", BoardComponent.List, undefined)).toBe("http://127.0.0.1:4000/?token=abc");
  });

  it("serves the fixture board until --stop stops it, and says none is running after", async () => {
    const port = await freePort();
    const token = "cli-test-token-0123456789abcdefghijklmn";
    const serving = boardCommand({ fixture: true, port: String(port), token: token });
    const stateFile = join(boardFixturePathsOf(boardFixtureDirOf()).boardDir, BOARD_STATE_FILE_NAME);
    for (let waited = 0; !existsSync(stateFile) && waited < 100; waited++) await new Promise((resolveWait) => setTimeout(resolveWait, 50));
    expect(stdout.join("")).toContain(`(FIXTURE, sample data in`);
    expect(stdout.join("")).toContain(`http://127.0.0.1:${port}/?token=${token}`);
    await boardCommand({ fixture: true, stop: true });
    await serving;
    expect(stdout.join("")).toContain("muggle board: stopped");
    await boardCommand({ fixture: true, stop: true });
    expect(stdout.join("")).toContain("none running");
  });
});

describe("muggle board declare", () => {
  it("turns each kind and its flags into a ledger request", () => {
    expect(declarationRequestOf(DeclareKind.Task, { goal: "Ship", parent: "none", session: "s1" })).toEqual({ kind: LedgerEntryKind.Task, goal: "Ship", parentId: null, sessionId: "s1" });
    expect(declarationRequestOf(DeclareKind.Join, { task: "t", session: "s1" })).toEqual({ kind: LedgerEntryKind.Session, taskId: "t", sessionId: "s1" });
    expect(declarationRequestOf(DeclareKind.Parent, { task: "t", parent: "claude:x" })).toEqual({ kind: LedgerEntryKind.Parent, taskId: "t", parentId: "claude:x" });
    expect(declarationRequestOf(DeclareKind.Milestone, { task: "t", title: "Done it", state: "done" })).toEqual({ kind: LedgerEntryKind.Deliverable, taskId: "t", deliverableKind: DeliverableKind.Milestone, title: "Done it", state: "done" });
    expect(declarationRequestOf(DeclareKind.Spec, { task: "t", title: "Spec", state: "drafting", url: "https://x" })).toMatchObject({ deliverableKind: DeliverableKind.Spec, link: "https://x" });
    expect(declarationRequestOf(DeclareKind.PullRequest, { task: "t", url: "https://github.com/o/r/pull/1", state: "open" })).toMatchObject({ deliverableKind: DeliverableKind.PullRequest });
  });

  it("refuses an unknown kind, or a declaration the ledger would refuse, before writing anything", () => {
    boardDeclareCommand("epic", {});
    expect(stderr.join("")).toContain("declare takes one of: task, milestone, spec, pr, join, parent");
    boardDeclareCommand("milestone", { title: "x", state: "done" });
    expect(stderr.join("")).toContain("the task is missing");
    expect(process.exitCode).toBe(1);
  });
});

describe("app window", () => {
  it("opens in the first installed Chromium-family browser, or reports none", () => {
    const edge = "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe";
    expect(appWindowCommand("http://127.0.0.1:1/", "win32", (path) => path === edge)).toEqual({ executable: edge, args: ["--app=http://127.0.0.1:1/", "--window-size=440,720"] });
    expect(appWindowCommand("http://127.0.0.1:1/", "linux", () => false)).toBeUndefined();
    expect(appWindowCommand("http://127.0.0.1:1/", "aix", () => true)).toBeUndefined();
  });
});
