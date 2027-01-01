import { describe, expect, it } from "vitest";
import { deriveSessionHealth } from "../../../watch/register/session-health.js";
import { SessionHealth, type AccountUsage, type SessionFactsEntry } from "../../../watch/register/types.js";
import { ClaudeJobState, ClaudeTurnStatus, WatcherLiveness, WorkSessionAgent, type LimitStop } from "../../../watch/types.js";

const NOW_MS = Date.parse("2026-12-31T12:00:00Z");
const MINUTE_MS = 60_000;
const exhausted: AccountUsage = { agent: WorkSessionAgent.Claude, accountId: "a1", windows: [{ name: "seven_day", usedPercent: 100, resetsAtMs: NOW_MS + MINUTE_MS }], readAtMs: NOW_MS };
const limitStop: LimitStop = { noticeUuid: "n", noticedAtMs: NOW_MS - 11 * MINUTE_MS };
const PR_URL = "https://github.com/o/r/pull/7";
const watcherWith = (liveness: WatcherLiveness, isHeardByService = true) => [{ prUrl: PR_URL, liveness: liveness, isHeardByService: isHeardByService }];

// An idle session in memory that says it has work left, eleven minutes after its last turn.
function factsOf(overrides: Partial<SessionFactsEntry> = {}): SessionFactsEntry {
  return {
    agent: WorkSessionAgent.Claude,
    sessionId: "s1",
    accountId: "a1",
    isInMemory: true,
    turnStatus: ClaudeTurnStatus.Idle,
    declaredState: ClaudeJobState.Working,
    lastTurnAtMs: NOW_MS - 11 * MINUTE_MS,
    watchers: [],
    isParked: false,
    ...overrides,
  };
}

const offline = { isInMemory: false, turnStatus: undefined };
const done = { declaredState: ClaudeJobState.Done };
const codex = { agent: WorkSessionAgent.Codex, isInMemory: undefined, declaredState: undefined };

describe("deriveSessionHealth", () => {
  it.each<[string, Partial<SessionFactsEntry>, SessionHealth, AccountUsage?, LimitStop?]>([
    ["work left, idle 11 min, nothing running", {}, SessionHealth.Slacking],
    ["the same, idle 9 min", { lastTurnAtMs: NOW_MS - 9 * MINUTE_MS }, SessionHealth.Working],
    ["the same with no process", offline, SessionHealth.Slacking],
    ["a wake-up it set itself", { isSelfWaking: true }, SessionHealth.Working],
    ["a background command running", { backgroundTaskCount: 1 }, SessionHealth.Working],
    ["a background command recorded by a process that is gone", { ...offline, backgroundTaskCount: 1 }, SessionHealth.Slacking],
    ["a turn in flight, though last declared blocked", { turnStatus: ClaudeTurnStatus.Busy, declaredState: ClaudeJobState.Blocked }, SessionHealth.Working],
    ["blocked on the user, account at its limit", { declaredState: ClaudeJobState.Blocked }, SessionHealth.NeedsYou, exhausted],
    ["waiting on a permission", { turnStatus: ClaudeTurnStatus.Waiting }, SessionHealth.NeedsYou],
    ["done", done, SessionHealth.Finished],
    ["done, account at its limit", done, SessionHealth.Finished, exhausted],
    ["done with background work still running", { ...done, backgroundTaskCount: 1 }, SessionHealth.Working],
    ["done with a watched pull request", { ...done, watchers: watcherWith(WatcherLiveness.Polling) }, SessionHealth.Watching],
    ["done, its only background command being that watcher", { ...done, backgroundTaskCount: 1, watchers: watcherWith(WatcherLiveness.Polling, false) }, SessionHealth.Watching],
    ["last turn ended on a limit", {}, SessionHealth.AtLimit, undefined, limitStop],
    ["work left, account at its limit", {}, SessionHealth.AtLimit, exhausted],
    ["work left on a watched pull request", { watchers: watcherWith(WatcherLiveness.Polling) }, SessionHealth.Watching],
    ["no readable last turn", { lastTurnAtMs: undefined }, SessionHealth.Unknown],
    ["no declared state", { declaredState: undefined }, SessionHealth.Unknown],
    ["stopped with claude stop", { ...offline, declaredState: ClaudeJobState.Stopped }, SessionHealth.Unknown],
    ["parked, though it was stopped", { ...offline, declaredState: ClaudeJobState.Stopped, isParked: true }, SessionHealth.Finished],
    ["failed", { ...offline, declaredState: ClaudeJobState.Failed }, SessionHealth.Unknown],
    ["Codex mid-turn", { ...codex, turnStatus: ClaudeTurnStatus.Busy, lastTurnAtMs: NOW_MS - 9 * MINUTE_MS }, SessionHealth.Working],
    ["Codex mid-turn but silent", { ...codex, turnStatus: ClaudeTurnStatus.Busy }, SessionHealth.Unknown],
    ["Codex between turns", codex, SessionHealth.Unknown],
  ])("%s", (_, overrides, expected, usage, stop) => {
    expect(deriveSessionHealth(factsOf(overrides), usage, stop, NOW_MS).health).toBe(expected);
  });

  it("names what it could not judge", () => {
    const unwatched = deriveSessionHealth(factsOf({ ...done, watchers: watcherWith(WatcherLiveness.Dead) }), undefined, undefined, NOW_MS);
    expect(unwatched.health).toBe(SessionHealth.Unknown);
    expect(unwatched.reason).toContain(PR_URL);
    expect(deriveSessionHealth(factsOf(codex), undefined, undefined, NOW_MS).reason).toBe("Codex does not record whether work is left");
  });
});
