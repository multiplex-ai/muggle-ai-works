import { mkdirSync, rmSync } from "fs";
import { join } from "path";
import { afterEach, describe, expect, it } from "vitest";
import { accountsOf, readClaudeAccountEmails } from "../../board/sources/accounts-source.js";
import { readClaudeJobSessions } from "../../board/sources/claude-jobs-source.js";
import { readCodexSessions } from "../../board/sources/codex-source.js";
import { createSlotReader, e2eStateOf, readSlot } from "../../board/sources/slot-source.js";
import { DeliverableKind, DeliverableState, SessionActivity } from "../../board/types.js";
import { WorkSessionAgent } from "../../watch/types.js";
import { makeBoardHome, minutesAgo, TEST_NOW_MS, writeAged } from "./board-fixtures.js";

const createdDirs: string[] = [];
afterEach(() => {
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function home() {
  const made = makeBoardHome();
  createdDirs.push(made.root);
  return made;
}

function job(fields: Record<string, unknown>): string {
  return JSON.stringify({ createdAt: minutesAgo(60), updatedAt: minutesAgo(2), ...fields });
}

describe("readClaudeJobSessions", () => {
  it("reads each job's intent, activity, account and PRs, skipping unreadable records", () => {
    const { paths } = home();
    writeAged(join(paths.claudeJobsDir, "a1", "state.json"), job({ sessionId: "s-a", name: "Ship it", intent: "Ship the CSV export", state: "working", tempo: "active", detail: "PR open", bridgeOwnerAccountUuid: "acct-1", children: [{ kind: "pr", href: "https://github.com/o/r/pull/1" }, { kind: "pr", href: "https://github.com/o/r/pull/1" }, { kind: "frame", href: "x" }, null] }));
    writeAged(join(paths.claudeJobsDir, "b2", "state.json"), job({ name: "Idle one", state: "working", tempo: "idle" }));
    writeAged(join(paths.claudeJobsDir, "c3", "state.json"), job({ state: "blocked" }));
    writeAged(join(paths.claudeJobsDir, "d4", "state.json"), job({ state: "done" }));
    writeAged(join(paths.claudeJobsDir, "e5", "state.json"), job({ state: "failed" }));
    writeAged(join(paths.claudeJobsDir, "f6", "state.json"), job({ state: "stopped" }));
    writeAged(join(paths.claudeJobsDir, "g7", "state.json"), "not json");
    writeAged(join(paths.claudeJobsDir, "h8", "state.json"), "[1]");
    mkdirSync(join(paths.claudeJobsDir, "i9"), { recursive: true });
    const sessions = readClaudeJobSessions(paths.claudeJobsDir);
    const byId = new Map(sessions.map((evidence) => [evidence.session.sessionId, evidence]));
    expect(sessions).toHaveLength(6);
    expect(byId.get("s-a")).toMatchObject({ goal: "Ship the CSV export", pullRequestLinks: ["https://github.com/o/r/pull/1"], session: { name: "Ship it", activity: SessionActivity.Working, accountId: "acct-1" } });
    expect(byId.get("s-a")?.session.events.map((event) => event.text)).toEqual(["Session started", "PR open"]);
    expect(byId.get("b2")).toMatchObject({ goal: "Idle one", session: { activity: SessionActivity.Waiting } });
    expect(byId.get("c3")?.session.activity).toBe(SessionActivity.Blocked);
    expect(byId.get("d4")?.session.activity).toBe(SessionActivity.Done);
    expect(byId.get("e5")?.session.activity).toBe(SessionActivity.Failed);
    expect(byId.get("f6")).toMatchObject({ goal: "Claude job f6", session: { activity: SessionActivity.Gone } });
    expect(readClaudeJobSessions(join(paths.claudeJobsDir, "absent"))).toEqual([]);
  });
});

describe("readCodexSessions and accounts", () => {
  it("degrades a Codex session to its folder and turn, and labels accounts by known email", () => {
    const { root, paths } = home();
    const sessionId = "019a0000-0000-7000-8000-000000000005";
    writeAged(
      join(paths.codexSessionsDir, "2027", "01", "01", `rollout-2027-01-01T08-00-00-${sessionId}.jsonl`),
      [JSON.stringify({ type: "session_meta", payload: { id: sessionId, cwd: "/work/news", creator_account_id: "user-openai-1" } }), JSON.stringify({ type: "event_msg", payload: { type: "task_started" } }), ""].join("\n"),
      1,
    );
    const codex = readCodexSessions(paths.codexSessionsDir, TEST_NOW_MS);
    expect(codex).toHaveLength(1);
    expect(codex[0]).toMatchObject({ goal: "Codex in news", session: { agent: WorkSessionAgent.Codex, activity: SessionActivity.Working, accountId: "user-openai-1" } });
    writeAged(paths.claudeGlobalConfigFile, JSON.stringify({ oauthAccount: { accountUuid: "acct-1", emailAddress: "me@example.com" } }));
    const emails = readClaudeAccountEmails(paths.claudeGlobalConfigFile);
    expect(emails.get("acct-1")).toBe("me@example.com");
    expect(readClaudeAccountEmails(join(root, "absent.json")).size).toBe(0);
    const claude = { session: { ...codex[0].session, agent: WorkSessionAgent.Claude, accountId: "acct-1" }, goal: "g", pullRequestLinks: [] };
    const unknown = { session: { ...codex[0].session, agent: WorkSessionAgent.Claude, accountId: "acct-2-long-id" }, goal: "g", pullRequestLinks: [] };
    expect(accountsOf([...codex, claude, unknown, claude], emails).map((account) => account.label)).toEqual(["Claude · acct-2-l", "Claude · me@example.com", "OpenAI · user-ope"]);
  });
});

describe("slot source", () => {
  it("reads E2E standing from the cycle's marks and markers", () => {
    const marker = (text: string) => [{ at: minutesAgo(1), text: text }];
    expect(e2eStateOf([], true)).toBe(DeliverableState.E2eFailing);
    expect(e2eStateOf([], false)).toBe(DeliverableState.Open);
    expect(e2eStateOf(marker("Stage 6 done — E2E PASS 4/4 (runId r1)"), false)).toBe(DeliverableState.E2ePassing);
    expect(e2eStateOf(marker("Stage 7 done — walkthrough settled [E2E FAILING] 1 FAILED"), false)).toBe(DeliverableState.E2eFailing);
    expect(e2eStateOf(marker("Stage 7 done — walkthrough settled SKIPPED NO_WEB_SURFACE, DC1 PASS"), false)).toBe(DeliverableState.Open);
    expect(e2eStateOf(marker("Stage 6 done — run queued"), false)).toBe(DeliverableState.Open);
    expect(e2eStateOf(marker("Stage 5 done — vitest PASS"), false)).toBe(DeliverableState.Open);
  });

  it("makes a task of each slot: goal, PRs, spec, decisions, watcher and trace", () => {
    const { paths } = home();
    const slot = (slug: string, file: string, content: string, age = 10) => writeAged(join(paths.slotsDir, slug, file), content, age);
    slot("build", "state.md", "**Slug:** build\n- Task: Build the export\nDesign: finalized — design PR https://github.com/o/brain/pull/5 merged 2026-12-02\n");
    slot("build", "prs.json", JSON.stringify([{ url: "https://github.com/o/r/pull/7", state: "open" }, { state: "open" }]));
    slot("build", "owner.json", JSON.stringify({ session_id: "owner-1" }));
    slot("build", "last_seen.json", JSON.stringify({ "o/r#7": { decisions: { d1: { state: "open" } }, forward_stages_in_flight: true } }));
    slot("build", "watch-heartbeat", "", 1);
    slot("build", "iterations/001.md", "# Iteration 001\n\nStage 1 done — pre-flight\nStage 6 done — E2E PASS 2/2\n");
    const build = readSlot(paths.slotsDir, "build", TEST_NOW_MS)?.evidence;
    expect(build).toMatchObject({ id: "slot:build", goal: "Build the export", hasOpenDecision: true, hasLiveWatcher: true, ownerSessionId: "owner-1" });
    expect(build?.deliverables.map((deliverable) => [deliverable.kind, deliverable.state, deliverable.title])).toEqual([
      [DeliverableKind.Spec, DeliverableState.Approved, "Design"],
      [DeliverableKind.PullRequest, DeliverableState.E2ePassing, "r#7"],
    ]);
    expect(build?.sessions[0]).toMatchObject({ activity: SessionActivity.Working, name: "muggle-do build" });
    expect(build?.sessions[0].events.map((event) => event.text)).toEqual(["Stage 1 done — pre-flight", "Stage 6 done — E2E PASS 2/2"]);
    expect(readSlot(paths.slotsDir, "absent", TEST_NOW_MS)).toBeUndefined();
  });

  it("folds a design slot into the build it serves, drops stale decisions on terminal PRs, and skips stopped slots", () => {
    const { paths } = home();
    const slot = (slug: string, file: string, content: string, age = 10) => writeAged(join(paths.slotsDir, slug, file), content, age);
    slot("export", "state.md", "- Task: Export\nDesign: pending — https://github.com/o/brain/pull/9\n", 300);
    slot("export-design", "state.md", "**Design PR for:** export\n**Design doc:** product/export-design.md\n- Task: Export design\n", 300);
    slot("export-design", "prs.json", JSON.stringify([{ url: "https://github.com/o/brain/pull/9", state: "merged" }]), 300);
    slot("export-design", "last_seen.json", JSON.stringify({ "o/brain#9": { blocked: { reason: "x" } } }), 300);
    slot("lonely-design", "state.md", "**Design PR for:** gone\n- Task: Lonely design\n", 300);
    slot("old.stopped", "state.md", "- Task: Stopped\n");
    slot("needs-requirements", "requirements.md", "**Goal:** From requirements\n", 300);
    slot("needs-requirements", "state.md", "**Slug:** needs-requirements\nDesign: rejected — closed\n", 300);
    slot("needs-requirements", "result.md", "[E2E FAILING] twice\n", 300);
    slot("needs-requirements", "prs.json", JSON.stringify({ url: "https://github.com/o/r/pull/3", state: "open" }), 300);
    const readSlots = createSlotReader();
    const tasks = readSlots(paths.slotsDir, TEST_NOW_MS);
    const byId = new Map(tasks.map((task) => [task.id, task]));
    expect([...byId.keys()].sort()).toEqual(["slot:export", "slot:lonely-design", "slot:needs-requirements"]);
    const exported = byId.get("slot:export");
    expect(exported?.deliverables.map((deliverable) => `${deliverable.kind}:${deliverable.state}:${deliverable.title}`)).toEqual(["spec:approved:export-design.md", "pr:merged:brain#9"]);
    expect(exported?.hasOpenDecision).toBe(false);
    expect(exported?.sessions.map((session) => session.activity)).toEqual([SessionActivity.Done, SessionActivity.Gone]);
    expect(byId.get("slot:lonely-design")?.deliverables).toEqual([expect.objectContaining({ kind: DeliverableKind.Spec, state: DeliverableState.Drafting })]);
    expect(byId.get("slot:needs-requirements")).toMatchObject({ goal: "From requirements", deliverables: [expect.objectContaining({ state: DeliverableState.E2eFailing })] });
    expect(readSlots(paths.slotsDir, TEST_NOW_MS)).toEqual(tasks);
    expect(createSlotReader()(join(paths.slotsDir, "absent"), TEST_NOW_MS)).toEqual([]);
  });
});
