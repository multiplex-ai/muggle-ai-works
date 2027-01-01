import { mkdirSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { afterEach, describe, expect, it } from "vitest";
import { BYTES_PER_GB } from "../../../memory-wait/constants.js";
import { executeNudges, nudgePromptOf, planNudges, stalledSessionFindings } from "../../../watch/capabilities/nudge-sessions.js";
import { NudgeAction, type NudgeAttempt, type NudgePlanContext } from "../../../watch/capabilities/types.js";
import { SessionHealth, type SessionRegisterEntry } from "../../../watch/register/types.js";
import { ClaudeSessionKind, WatcherRecoveryOutcome, WatchEventKind, WatchEventSource, WorkSessionAgent, type RecoveryExecutionDeps, type WorkSession } from "../../../watch/types.js";
import { makeTempDir, scriptedRunner, succeeded } from "../fixtures.js";

const NOW_MS = Date.parse("2026-12-31T12:00:00Z");
const HOUR_MS = 60 * 60_000;
const SESSION_ID = "aaaaaaaa-0000-4000-8000-000000000001";
const createdDirs: string[] = [];

afterEach(() => {
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function slackingEntry(overrides: Partial<SessionRegisterEntry> = {}): SessionRegisterEntry {
  return {
    agent: WorkSessionAgent.Claude,
    sessionId: SESSION_ID,
    shortId: "aaaaaaaa",
    name: "csv export",
    accountId: "account-1",
    isInMemory: true,
    nextStep: "write the totals row",
    watchers: [],
    isParked: false,
    health: SessionHealth.Slacking,
    healthReason: "work left",
    ...overrides,
  };
}

function listedSession(overrides: Partial<WorkSession> = {}): WorkSession {
  return { agent: WorkSessionAgent.Claude, sessionId: SESSION_ID, shortId: "aaaaaaaa", kind: ClaudeSessionKind.Background, ...overrides };
}

function contextOf(overrides: Partial<NudgePlanContext> = {}): NudgePlanContext {
  return {
    nowMs: NOW_MS,
    sessions: [listedSession()],
    keptDownSessions: [],
    freeMemoryBytes: 8 * BYTES_PER_GB,
    signedInAccountId: "account-1",
    isUsageLimitInForce: false,
    headShaBySessionId: new Map(),
    maxNudges: 2,
    isFolderPresent: () => true,
    ...overrides,
  };
}

const attemptAt = (hoursAgo: number, overrides: Partial<NudgeAttempt> = {}): NudgeAttempt => ({
  at: new Date(NOW_MS - hoursAgo * HOUR_MS).toISOString(),
  nextStep: "write the totals row",
  isSent: true,
  ...overrides,
});

const actionsOf = (entry: SessionRegisterEntry, context: Partial<NudgePlanContext> = {}, attempts: NudgeAttempt[] = []) =>
  planNudges([entry], { [SESSION_ID]: attempts }, contextOf(context)).map((decision) => decision.action);

describe("planNudges", () => {
  it("nudges a slacking background session, stopping its idle process first", () => {
    expect(planNudges([slackingEntry()], {}, contextOf())).toMatchObject([{ action: NudgeAction.Nudge, sessionId: SESSION_ID, runningShortId: "aaaaaaaa", nextStep: "write the totals row" }]);
    expect(planNudges([slackingEntry({ isInMemory: false })], {}, contextOf())[0].runningShortId).toBeUndefined();
  });

  it.each(Object.values(SessionHealth).filter((health) => health !== SessionHealth.Slacking))("has nothing to say about a session that is %s", (health) => {
    expect(actionsOf(slackingEntry({ health: health }))).toEqual([]);
  });

  it.each<[string, Partial<SessionRegisterEntry>, Partial<NudgePlanContext>]>([
    ["a terminal session", {}, { sessions: [listedSession({ kind: ClaudeSessionKind.Interactive })] }],
    ["a session whose working folder is gone", {}, { isFolderPresent: () => false }],
    ["a session Claude no longer lists", {}, { sessions: [] }],
    ["a kept-down session", {}, { keptDownSessions: [{ sessionRef: "aaaaaaaa", heldAt: "", heldBy: WatchEventSource.Cli }] }],
    ["a parked session", { isParked: true }, {}],
    ["a session of another account", { accountId: "account-2" }, {}],
    ["a session whose account cannot be compared", {}, { signedInAccountId: undefined }],
  ])("skips %s", (_, entryOverrides, context) => {
    expect(actionsOf(slackingEntry(entryOverrides), context)).toEqual([NudgeAction.Skip]);
  });

  it("never nudges Codex", () => {
    expect(actionsOf(slackingEntry({ agent: WorkSessionAgent.Codex }))).toEqual([]);
  });

  it("nudges a session that records no account", () => {
    expect(actionsOf(slackingEntry({ accountId: undefined }))).toEqual([NudgeAction.Nudge]);
  });

  it.each<[string, Partial<NudgePlanContext>]>([
    ["free memory is under 2 GB", { freeMemoryBytes: 1.4 * BYTES_PER_GB }],
    ["the account is at a usage limit", { isUsageLimitInForce: true }],
    ["the tick has used its resumes", { maxNudges: 0 }],
  ])("waits while %s", (_, context) => {
    expect(actionsOf(slackingEntry(), context)).toEqual([NudgeAction.Wait]);
  });

  it("skips a third nudge in 24 hours, failed ones included, even after progress", () => {
    const moved = [attemptAt(5, { nextStep: "read the file" }), attemptAt(2, { nextStep: "parse it" })];
    expect(actionsOf(slackingEntry(), {}, moved)).toEqual([NudgeAction.Skip]);
    expect(actionsOf(slackingEntry(), {}, [attemptAt(5, { isSent: false }), attemptAt(2, { isSent: false })])).toEqual([NudgeAction.Skip]);
    expect(actionsOf(slackingEntry(), {}, [attemptAt(30, { nextStep: "read the file" }), attemptAt(2, { nextStep: "parse it" })])).toEqual([NudgeAction.Nudge]);
  });

  it("spends no nudge of the pass on a session it cannot resume", () => {
    const reachable = "bbbbbbbb-0000-4000-8000-000000000002";
    const entries = [slackingEntry(), slackingEntry({ sessionId: reachable, shortId: "bbbbbbbb" })];
    const sessions = [listedSession(), listedSession({ sessionId: reachable, shortId: "bbbbbbbb" })];
    const decisions = planNudges(entries, {}, contextOf({ sessions: sessions, maxNudges: 1, isFolderPresent: (sessionId) => sessionId === reachable }));
    expect(decisions.map((decision) => decision.action)).toEqual([NudgeAction.Skip, NudgeAction.Nudge]);
  });

  it("gives up after four nudges in a week with no new commit, however the next step is worded", () => {
    const reworded = [100, 76, 52, 28].map((hoursAgo) => attemptAt(hoursAgo, { nextStep: `step as told ${hoursAgo}h ago`, headSha: "c1", isSent: hoursAgo !== 52 }));
    const atCommit = (headSha: string) => ({ headShaBySessionId: new Map([[SESSION_ID, headSha]]) });
    expect(actionsOf(slackingEntry(), atCommit("c1"), reworded)).toEqual([NudgeAction.Skip]);
    expect(actionsOf(slackingEntry(), atCommit("c2"), reworded)).toEqual([NudgeAction.Nudge]);
    expect(actionsOf(slackingEntry(), atCommit("c1"), reworded.slice(1))).toEqual([NudgeAction.Nudge]);
    expect(stalledSessionFindings([slackingEntry()], { [SESSION_ID]: reworded }, new Map([[SESSION_ID, "c1"]]), NOW_MS)).toHaveLength(1);
  });

  it("stops nudging a session two nudges did not move, until its next step or commit changes", () => {
    const stuck = [attemptAt(50, { headSha: "c1" }), attemptAt(49, { headSha: "c1" })];
    const atCommit = (headSha: string) => ({ headShaBySessionId: new Map([[SESSION_ID, headSha]]) });
    expect(actionsOf(slackingEntry(), atCommit("c1"), stuck)).toEqual([NudgeAction.Skip]);
    expect(actionsOf(slackingEntry(), atCommit("c2"), stuck)).toEqual([NudgeAction.Nudge]);
    expect(actionsOf(slackingEntry({ nextStep: "add the header" }), atCommit("c1"), stuck)).toEqual([NudgeAction.Nudge]);
  });
});

describe("stalledSessionFindings", () => {
  const twice = { [SESSION_ID]: [attemptAt(3), attemptAt(2)] };

  it("names a session two nudges did not move, without its next step", () => {
    const findings = stalledSessionFindings([slackingEntry()], twice, new Map(), NOW_MS);
    expect(findings).toHaveLength(1);
    expect(`${findings[0].subject} ${findings[0].message}`).toContain("csv export");
    expect(`${findings[0].subject} ${findings[0].message}`).not.toContain("totals row");
  });

  it("is quiet after one nudge, after progress, and once the session is no longer slacking", () => {
    expect(stalledSessionFindings([slackingEntry()], { [SESSION_ID]: [attemptAt(2)] }, new Map(), NOW_MS)).toEqual([]);
    expect(stalledSessionFindings([slackingEntry()], { [SESSION_ID]: [attemptAt(3, { isSent: false }), attemptAt(2)] }, new Map(), NOW_MS)).toEqual([]);
    expect(stalledSessionFindings([slackingEntry({ nextStep: "add the header" })], twice, new Map(), NOW_MS)).toEqual([]);
    expect(stalledSessionFindings([slackingEntry({ health: SessionHealth.NeedsYou })], twice, new Map(), NOW_MS)).toEqual([]);
  });
});

describe("nudgePromptOf", () => {
  it("quotes the recorded next step", () => {
    expect(nudgePromptOf("write the totals row")).toBe(
      'Muggle Watch: you stopped with work left. Your last recorded next step was: "write the totals row". Continue it now. If the work is finished, say so and stop. If you need the user, state exactly what you need and stop. Do not repeat an action that already succeeded.',
    );
  });

  it("leaves that sentence out when none is recorded, and keeps a long one to one short line", () => {
    expect(nudgePromptOf(undefined)).not.toContain("next step");
    expect(nudgePromptOf(`a\n${"b".repeat(5_000)}`)).toMatch(/was: "a b{400,600}…"/);
  });
});

describe("executeNudges", () => {
  function setUp(overrides: Partial<RecoveryExecutionDeps> = {}) {
    const root = makeTempDir("nudges");
    createdDirs.push(root);
    const cwd = join(root, "repo");
    mkdirSync(cwd, { recursive: true });
    mkdirSync(join(root, "projects", "repo"), { recursive: true });
    writeFileSync(join(root, "projects", "repo", `${SESSION_ID}.jsonl`), `${JSON.stringify({ cwd: cwd })}\n`);
    const runner = scriptedRunner(() => succeeded("backgrounded · aaaaaaaa · csv export"));
    const deps: RecoveryExecutionDeps = {
      runCommand: runner.runCommand,
      claudeProjectsDir: join(root, "projects"),
      nowMs: NOW_MS,
      canRestartIn: () => true,
      waitForExit: () => true,
      isSessionRunning: () => false,
      pinSessionName: () => undefined,
      ...overrides,
    };
    return { runner: runner, deps: deps };
  }
  const planned = () => planNudges([slackingEntry()], {}, contextOf());

  it("continues the session under its own id and records the nudge", () => {
    const { runner, deps } = setUp();
    const executed = executeNudges(planned(), {}, [slackingEntry()], deps, () => true);
    expect(executed.decisions[0].outcome).toBe(WatcherRecoveryOutcome.Resumed);
    expect(runner.calls.map((call) => call.args.slice(0, 3))).toEqual([["stop", "aaaaaaaa"], ["--resume", SESSION_ID, "--bg"]]);
    expect(executed.attemptsBySession[SESSION_ID]).toEqual([{ at: new Date(NOW_MS).toISOString(), nextStep: "write the totals row", isSent: true }]);
    expect(executed.events).toMatchObject([{ kind: WatchEventKind.Nudged, source: WatchEventSource.Tick }]);
    expect(JSON.stringify(executed.events)).not.toContain("totals row");
  });

  it("touches nothing in an untrusted workspace, running or not", () => {
    for (const isInMemory of [true, false]) {
      const { runner, deps } = setUp({ canRestartIn: () => false });
      const decisions = planNudges([slackingEntry({ isInMemory: isInMemory })], {}, contextOf());
      const executed = executeNudges(decisions, {}, [slackingEntry()], deps, () => true);
      expect(executed.decisions[0].outcome).toBe(WatcherRecoveryOutcome.RestartRefused);
      expect(executed.attemptsBySession[SESSION_ID][0].isSent).toBe(false);
      expect(runner.calls).toEqual([]);
    }
  });

  it("leaves a session alone whose turn started since the pass looked, without using up a nudge", () => {
    const { runner, deps } = setUp();
    const executed = executeNudges(planned(), {}, [slackingEntry()], deps, () => false);
    expect(executed.decisions[0]).toMatchObject({ action: NudgeAction.Wait });
    expect(executed.attemptsBySession).toEqual({});
    expect(runner.calls).toEqual([]);
  });

  it("remembers nudges for a week of unfinished work, and forgets them once it settles or is gone", () => {
    const { deps } = setUp();
    const old = { [SESSION_ID]: [attemptAt(50), attemptAt(49)] };
    expect(executeNudges([], old, [slackingEntry()], deps, () => true).attemptsBySession).toEqual(old);
    expect(executeNudges([], old, [slackingEntry({ health: SessionHealth.Working })], deps, () => true).attemptsBySession).toEqual(old);
    expect(executeNudges([], old, [slackingEntry({ health: SessionHealth.Finished })], deps, () => true).attemptsBySession).toEqual({});
    expect(executeNudges([], old, [], deps, () => true).attemptsBySession).toEqual({});
  });
});
