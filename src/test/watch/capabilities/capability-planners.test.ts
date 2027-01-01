import { readFileSync, rmSync } from "fs";
import { describe, expect, it, afterEach } from "vitest";
import { PreferenceKey, PreferenceValue, type IPreferences } from "../../../../packages/mcps/src/shared/preferences-types.js";
import { DEFAULT_PREFERENCES } from "../../../../packages/mcps/src/shared/preferences-constants.js";
import { BYTES_PER_GB } from "../../../memory-wait/constants.js";
import { observeSessionTitles, planTitleAlignment } from "../../../watch/capabilities/align-titles.js";
import { executePullRequestArms, planPullRequestArms, resolvePullRequestOwners } from "../../../watch/capabilities/arm-pull-requests.js";
import { capabilityOfPreferenceKey, capabilitySwitchesOf, resolveCapabilityStates } from "../../../watch/capabilities/capability-switches.js";
import { PULL_REQUEST_OWNER_RECHECK_MS, PULL_REQUEST_STALE_MS, RESTORE_RESTART_COOLDOWN_MS } from "../../../watch/capabilities/constants.js";
import { holdSession, isKeptDown, readKeepDownList, releaseSession } from "../../../watch/capabilities/keep-down-list.js";
import { memoryShortfallOf } from "../../../watch/capabilities/memory-gate.js";
import { planReapedWorkWakes } from "../../../watch/capabilities/restart-reaped-work.js";
import { planSessionRestores } from "../../../watch/capabilities/restore-sessions.js";
import { PullRequestArmAction, ReapedWorkWakeAction, WatchCapability } from "../../../watch/capabilities/types.js";
import {
  ClaudeJobState,
  ClaudeProcessStatus,
  ClaudeSessionKind,
  ClaudeTurnStatus,
  ReloadAction,
  WatchEventSource,
  WorkSessionAgent,
  type WorkSession,
} from "../../../watch/types.js";
import { makeTempDir } from "../fixtures.js";

const NOW_MS = Date.parse("2026-12-30T12:00:00Z");
const ENOUGH_MEMORY = 8 * BYTES_PER_GB;
const LOW_MEMORY = 1.4 * BYTES_PER_GB;
const createdDirs: string[] = [];

afterEach(() => {
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function liveSession(sessionId: string, fields: Partial<WorkSession> = {}): WorkSession {
  return {
    agent: WorkSessionAgent.Claude,
    sessionId: sessionId,
    shortId: sessionId.slice(0, 8),
    name: `${sessionId} name`,
    cwd: "/repo",
    kind: ClaudeSessionKind.Background,
    turnStatus: ClaudeTurnStatus.Idle,
    processStatus: ClaudeProcessStatus.Idle,
    pid: 100,
    ...fields,
  };
}

function offlineSession(sessionId: string, jobState: ClaudeJobState): WorkSession {
  return { ...liveSession(sessionId, { jobState: jobState }), pid: undefined, turnStatus: undefined, processStatus: undefined };
}

describe("capability switches", () => {
  it("are off unless the preference is always", () => {
    const preferences: IPreferences = {
      ...DEFAULT_PREFERENCES,
      [PreferenceKey.WatchRestoreSessions]: PreferenceValue.Always,
      [PreferenceKey.WatchAlignTitles]: PreferenceValue.Ask,
      [PreferenceKey.WatchArmPullRequests]: PreferenceValue.Never,
    };
    const switches = capabilitySwitchesOf(resolveCapabilityStates(preferences));
    expect(switches[WatchCapability.RestoreSessions]).toBe(true);
    expect(switches[WatchCapability.AlignTitles]).toBe(false);
    expect(switches[WatchCapability.ArmOpenPullRequests]).toBe(false);
  });

  it("keep Remote Control relinking on by default and every new capability off", () => {
    const switches = capabilitySwitchesOf(resolveCapabilityStates(DEFAULT_PREFERENCES));
    expect(switches).toEqual({
      [WatchCapability.RestoreSessions]: false,
      [WatchCapability.RelinkRemoteControl]: true,
      [WatchCapability.AlignTitles]: false,
      [WatchCapability.ArmOpenPullRequests]: false,
      [WatchCapability.RestartReapedWork]: false,
      [WatchCapability.NudgeSessions]: false,
      [WatchCapability.MonitorLocalE2e]: false,
    });
  });

  it("map each preference key back to its capability", () => {
    expect(capabilityOfPreferenceKey(PreferenceKey.WatchMonitorLocalE2e)).toBe(WatchCapability.MonitorLocalE2e);
    expect(capabilityOfPreferenceKey(PreferenceKey.AutoLogin)).toBeUndefined();
  });
});

describe("memory gate", () => {
  it("passes at 2 GB free and names the shortfall below it", () => {
    expect(memoryShortfallOf(2 * BYTES_PER_GB)).toBeUndefined();
    expect(memoryShortfallOf(LOW_MEMORY)).toMatch(/below 2 GB/);
  });
});

describe("keep-down list", () => {
  it("holds and releases a session by id, short id or long prefix, and refuses a too-short reference", () => {
    const watchDir = makeTempDir("keep-down");
    createdDirs.push(watchDir);
    expect(holdSession(watchDir, "6f573971", WatchEventSource.Cli, new Date(NOW_MS))).toBe(true);
    expect(holdSession(watchDir, "6f573971", WatchEventSource.Cli, new Date(NOW_MS))).toBe(false);
    expect(() => holdSession(watchDir, "6f5", WatchEventSource.Cli, new Date(NOW_MS))).toThrow();
    const list = readKeepDownList(watchDir);
    expect(isKeptDown(list, { sessionId: "6f573971-aaaa-bbbb", shortId: "zz" })).toBe(true);
    expect(isKeptDown(list, { sessionId: "other", shortId: "6f573971" })).toBe(true);
    expect(isKeptDown(list, { sessionId: "other", shortId: "other" })).toBe(false);
    expect(JSON.parse(readFileSync(`${watchDir}/keep-down.json`, "utf-8")).sessions[0].heldBy).toBe("cli");
    expect(releaseSession(watchDir, "6F573971")).toBe(true);
    expect(releaseSession(watchDir, "6f573971")).toBe(false);
  });
});

describe("planSessionRestores", () => {
  it("restores an offline background session and never one kept down, stopped by the user, or a Studio job", () => {
    const decisions = planSessionRestores(
      [
        offlineSession("done-session-1", ClaudeJobState.Done),
        offlineSession("held-session-1", ClaudeJobState.Done),
        offlineSession("stopped-session", ClaudeJobState.Stopped),
        { ...offlineSession("studio-session1", ClaudeJobState.Failed), name: "muggle-studio-claude-code-run" },
        liveSession("live-session-01"),
      ],
      [{ sessionRef: "held-session-1", heldAt: "", heldBy: WatchEventSource.Cli }],
      {},
      NOW_MS,
      3,
      ENOUGH_MEMORY,
      () => true,
    );
    expect(decisions.map((decision) => [decision.sessionId, decision.action])).toEqual([
      ["done-session-1", ReloadAction.Respawn],
      ["held-session-1", ReloadAction.Skip],
      ["stopped-session", ReloadAction.Skip],
      ["studio-session1", ReloadAction.Skip],
    ]);
    expect(decisions[2].reason).toContain("you stopped it");
  });

  it("waits for memory, keeps to the tick cap, and stops after two restores a day", () => {
    const sessions = [offlineSession("a-session-0001", ClaudeJobState.Failed), offlineSession("b-session-0001", ClaudeJobState.Done)];
    expect(planSessionRestores(sessions, [], {}, NOW_MS, 3, LOW_MEMORY, () => true).map((decision) => decision.action)).toEqual([ReloadAction.Defer, ReloadAction.Defer]);
    expect(planSessionRestores(sessions, [], {}, NOW_MS, 1, ENOUGH_MEMORY, () => true).map((decision) => decision.action)).toEqual([ReloadAction.Respawn, ReloadAction.Defer]);
    const twoToday = { "a-session-0001": [new Date(NOW_MS - 3 * 60 * 60_000).toISOString(), new Date(NOW_MS - 2 * 60 * 60_000).toISOString()] };
    expect(planSessionRestores(sessions, [], twoToday, NOW_MS, 3, ENOUGH_MEMORY, () => true)[0].action).toBe(ReloadAction.Skip);
    const justRestored = { "a-session-0001": [new Date(NOW_MS - RESTORE_RESTART_COOLDOWN_MS / 2).toISOString()] };
    expect(planSessionRestores(sessions, [], justRestored, NOW_MS, 3, ENOUGH_MEMORY, () => true)[0].reason).toContain("restored recently");
    expect(planSessionRestores(sessions, [], {}, NOW_MS, 3, ENOUGH_MEMORY, () => false)[0].reason).toContain("working folder is gone");
  });
});

describe("planTitleAlignment", () => {
  const titles = (sessions: WorkSession[], title: string) => observeSessionTitles(sessions, () => title);

  it("restarts an idle background session whose claude.ai title differs, at most twice", () => {
    const sessions = [liveSession("title-session-1", { name: "csv export" })];
    const observed = titles(sessions, "old title");
    expect(observed[0]).toMatchObject({ isMatching: false, claudeAiTitle: "old title", localName: "csv export" });
    expect(planTitleAlignment(sessions, observed, {}, NOW_MS, 3, ENOUGH_MEMORY)[0].action).toBe(ReloadAction.Respawn);
    const twoAttempts = { "title-session-1": [new Date(NOW_MS - 60_000).toISOString(), new Date(NOW_MS - 120_000).toISOString()] };
    expect(planTitleAlignment(sessions, observed, twoAttempts, NOW_MS, 3, ENOUGH_MEMORY)[0].action).toBe(ReloadAction.Skip);
  });

  it("leaves matching titles, busy sessions and terminal sessions unrestarted", () => {
    const busy = liveSession("busy-session-01", { name: "csv export", processStatus: ClaudeProcessStatus.Busy, turnStatus: ClaudeTurnStatus.Working });
    const terminal = liveSession("terminal-sess-1", { name: "csv export", kind: ClaudeSessionKind.Interactive });
    const matching = liveSession("match-session-1", { name: "same" });
    const decisions = planTitleAlignment(
      [busy, terminal, matching],
      [...titles([busy, terminal], "old"), ...titles([matching], "same")],
      {},
      NOW_MS,
      3,
      ENOUGH_MEMORY,
    );
    expect(decisions.map((decision) => decision.action)).toEqual([ReloadAction.Defer, ReloadAction.NotifyManual]);
  });
});

describe("arm pull requests", () => {
  const pr = (number: number, updatedAt = new Date(NOW_MS - 60_000).toISOString()) => ({
    repo: "o/r",
    number: number,
    url: `https://github.com/o/r/pull/${number}`,
    updatedAt: updatedAt,
  });

  it("finds the owner from the job that opened it, else the session that first mentions it", () => {
    const sessions = [liveSession("late-mention-01"), liveSession("early-mention-1")];
    const mentionAt: Record<string, number> = { "late-mention-01": NOW_MS - 1_000, "early-mention-1": NOW_MS - 9_000 };
    const owners = resolvePullRequestOwners(
      [pr(1), pr(2)],
      [{ shortId: "job1", sessionId: "job-session-001", pullRequestUrls: [pr(1).url] }],
      sessions,
      {},
      NOW_MS,
      (sessionId) => mentionAt[sessionId],
      { remainingBytes: 1_000 },
    );
    expect(owners.ownerByUrl.get(pr(1).url)).toBe("job-session-001");
    expect(owners.ownerByUrl.get(pr(2).url)).toBe("early-mention-1");
  });

  it("remembers no owner only after a full search, and looks again after the recheck window", () => {
    const search = (budget: number, previous = {}) =>
      resolvePullRequestOwners([pr(3)], [], [liveSession("any-session-001")], previous, NOW_MS, () => undefined, { remainingBytes: budget });
    expect(search(0).records).toEqual({});
    const full = search(1_000);
    expect(full.records[pr(3).url].ownerSessionId).toBeUndefined();
    const stale = { [pr(3).url]: { resolvedAt: new Date(NOW_MS - PULL_REQUEST_OWNER_RECHECK_MS - 1).toISOString() } };
    expect(search(1_000, stale).records[pr(3).url].resolvedAt).toBe(new Date(NOW_MS).toISOString());
  });

  it("arms an owned PR and reports watched, stopped, stale and unowned ones without guessing", () => {
    const owners = new Map<string, string | undefined>([[pr(4).url, "owner-session-1"]]);
    const decisions = planPullRequestArms(
      [pr(4), pr(5), pr(6), pr(7, new Date(NOW_MS - PULL_REQUEST_STALE_MS - 1).toISOString()), pr(8)],
      new Set([pr(5).url]),
      new Set([pr(6).url]),
      owners,
      NOW_MS,
    );
    expect(decisions.map((decision) => [decision.number, decision.action])).toEqual([
      [4, PullRequestArmAction.Armed],
      [6, PullRequestArmAction.Stopped],
      [7, PullRequestArmAction.Stale],
      [8, PullRequestArmAction.NoOwner],
    ]);
    const executed = executePullRequestArms(decisions, () => "gh could not read its base branch", "2026-12-30T12:00:00.000Z");
    expect(executed.decisions[0].action).toBe(PullRequestArmAction.ArmFailed);
    expect(executed.events).toEqual([expect.objectContaining({ kind: "pull-request-arm-failed", subject: "o/r#4", source: "tick" })]);
  });
});

describe("planReapedWorkWakes", () => {
  const episode = { unrestartedNotices: [{ taskId: "b8k2", killedWorkLabel: "npm run dev" }], isHeldByUser: false };

  it("waits for 2 GB free, then wakes the idle owner once per episode", () => {
    const sessions = [liveSession("reaped-session1")];
    const episodes = new Map([["reaped-session1", episode]]);
    expect(planReapedWorkWakes(sessions, episodes, {}, NOW_MS, LOW_MEMORY, 3)[0].action).toBe(ReapedWorkWakeAction.WaitForMemory);
    const wake = planReapedWorkWakes(sessions, episodes, {}, NOW_MS, ENOUGH_MEMORY, 3)[0];
    expect(wake).toMatchObject({ action: ReapedWorkWakeAction.Wake, runningShortId: "reaped-s", noticeKey: "b8k2" });
    const woken = { "reaped-session1": [{ noticeKey: "b8k2", at: new Date(NOW_MS - 60_000).toISOString(), isWoken: true }] };
    expect(planReapedWorkWakes(sessions, episodes, woken, NOW_MS, ENOUGH_MEMORY, 3)).toEqual([]);
  });

  it("never wakes a busy session, a terminal one, or work the user held", () => {
    const busy = liveSession("busy-reaped-001", { processStatus: ClaudeProcessStatus.Busy });
    const terminal = liveSession("term-reaped-001", { kind: ClaudeSessionKind.Interactive });
    const held = liveSession("held-reaped-001");
    const episodes = new Map([
      ["busy-reaped-001", episode],
      ["term-reaped-001", episode],
      ["held-reaped-001", { ...episode, isHeldByUser: true }],
    ]);
    const decisions = planReapedWorkWakes([busy, terminal, held], episodes, {}, NOW_MS, ENOUGH_MEMORY, 3);
    expect(decisions.map((decision) => decision.action)).toEqual([ReapedWorkWakeAction.Defer, ReapedWorkWakeAction.Skip]);
  });
});
