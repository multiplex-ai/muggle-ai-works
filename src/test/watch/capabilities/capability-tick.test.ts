import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { afterEach, describe, expect, it } from "vitest";
import { PreferenceKey, PreferenceValue } from "../../../../packages/mcps/src/shared/preferences-types.js";
import { DEFAULT_PREFERENCES } from "../../../../packages/mcps/src/shared/preferences-constants.js";
import { BYTES_PER_GB } from "../../../memory-wait/constants.js";
import { resolveCapabilityStates } from "../../../watch/capabilities/capability-switches.js";
import { holdSession } from "../../../watch/capabilities/keep-down-list.js";
import { PullRequestArmAction } from "../../../watch/capabilities/types.js";
import { TRUST_PROBE_SESSION_NAME } from "../../../watch/constants.js";
import { LocalE2eActivity } from "../../../watch/local-e2e/types.js";
import { readRegister } from "../../../watch/register/register-store.js";
import { SessionHealth } from "../../../watch/register/types.js";
import { WatchEventKind, WatchEventSource, WatchFindingCode, type WatchPaths, type WatchTickDeps } from "../../../watch/types.js";
import { runWatchTick } from "../../../watch/watch-service.js";
import { makeTempDir, makeWatchPaths, scriptedRunner, succeeded } from "../fixtures.js";

const NOW_MS = Date.parse("2026-12-30T12:00:00Z");
const ENOUGH_MEMORY = 8 * BYTES_PER_GB;
const createdDirs: string[] = [];

afterEach(() => {
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Machine {
  paths: WatchPaths;
  projectCwd: string;
  fullListing: unknown[];
  authoredPullRequests: unknown[];
}

function capabilitiesWith(onKeys: PreferenceKey[]) {
  const preferences = { ...DEFAULT_PREFERENCES };
  for (const key of onKeys) preferences[key] = PreferenceValue.Always;
  return resolveCapabilityStates(preferences);
}

function buildMachine(): Machine {
  const root = makeTempDir("capability-tick");
  createdDirs.push(root);
  const paths = makeWatchPaths(root);
  const projectCwd = join(root, "repo");
  mkdirSync(projectCwd, { recursive: true });
  mkdirSync(paths.watchDir, { recursive: true });
  return { paths: paths, projectCwd: projectCwd, fullListing: [], authoredPullRequests: [] };
}

function tickDeps(machine: Machine, onKeys: PreferenceKey[], freeMemoryBytes: number = ENOUGH_MEMORY) {
  const runner = scriptedRunner((executable, args) => {
    if (executable === "ps") return succeeded("");
    if (executable === "claude" && args[0] === "agents") return succeeded(JSON.stringify(args.includes("--all") ? machine.fullListing : []));
    if (executable === "claude" && args[0] === "--bg") return succeeded(`backgrounded · probe01 · ${TRUST_PROBE_SESSION_NAME}`);
    if (executable === "claude") return succeeded("ok");
    if (executable === "gh" && args[0] === "search") return succeeded(JSON.stringify(machine.authoredPullRequests));
    if (executable === "gh" && args[0] === "pr") return succeeded("main\n");
    return null;
  });
  const launches: Array<[string, string]> = [];
  const deps: WatchTickDeps = {
    nowMs: NOW_MS,
    platform: "linux",
    paths: machine.paths,
    runCommand: runner.runCommand,
    notify: () => undefined,
    isAutoReloadEnabled: false,
    isRecoveryEnabled: false,
    isRemoteControlKeptOn: false,
    isLimitResumeEnabled: false,
    isMcpRecoverEnabled: false,
    launchServiceLoop: (_slotDir, pr, _baseBranch, ownerSessionId) => {
      launches.push([`${pr.repo}#${pr.number}`, ownerSessionId]);
      return true;
    },
    sleep: () => undefined,
    capabilities: capabilitiesWith(onKeys),
    readFreeMemoryBytes: () => freeMemoryBytes,
  };
  return { deps: deps, runner: runner, launches: launches };
}

function readEvents(watchDir: string): Array<{ kind: WatchEventKind; subject?: string; message?: string; source?: string }> {
  return readFileSync(join(watchDir, "events.jsonl"), "utf-8").trim().split("\n").map((line) => JSON.parse(line));
}

function offlineListing(machine: Machine, sessionId: string, state: string) {
  return { id: sessionId.slice(0, 8), sessionId: sessionId, cwd: machine.projectCwd, kind: "background", state: state, name: `${sessionId} work` };
}

describe("runWatchTick with capability switches", () => {
  it("runs no capability while every switch is off: no full listing and no pull request search", () => {
    const machine = buildMachine();
    const { deps, runner } = tickDeps(machine, []);
    const snapshot = runWatchTick(deps);
    expect(runner.calls.some((call) => call.args.includes("--all"))).toBe(false);
    expect(runner.calls.some((call) => call.executable === "gh")).toBe(false);
    expect(snapshot.capabilities?.filter((state) => state.isOn).map((state) => state.preferenceKey)).toEqual([PreferenceKey.WatchRelinkRemoteControl]);
    expect(snapshot.restoreSessions).toBeUndefined();
    expect(snapshot.localE2e).toBeUndefined();
  });

  it("restores an offline background session, never one kept down, and records the restore", () => {
    const machine = buildMachine();
    machine.fullListing = [offlineListing(machine, "offline-session-a", "done"), offlineListing(machine, "kept-down-session", "failed")];
    holdSession(machine.paths.watchDir, "kept-down-session", WatchEventSource.Cli, new Date(NOW_MS));
    const { deps, runner } = tickDeps(machine, [PreferenceKey.WatchRestoreSessions]);
    const snapshot = runWatchTick(deps);
    expect(runner.calls.filter((call) => call.args[0] === "respawn").map((call) => call.args[1])).toEqual(["offline-"]);
    expect(snapshot.restoreSessions?.respawnedSessionIds).toEqual(["offline-session-a"]);
    expect(snapshot.keptDownSessions?.map((entry) => entry.sessionRef)).toEqual(["kept-down-session"]);
    expect(readEvents(machine.paths.watchDir)).toContainEqual(expect.objectContaining({ kind: WatchEventKind.Respawned }));
    const state = JSON.parse(readFileSync(join(machine.paths.watchDir, "state.json"), "utf-8"));
    expect(Object.keys(state.restoreRestartsBySession)).toEqual(["offline-session-a"]);
  });

  it("restarts nothing below 2 GB free memory", () => {
    const machine = buildMachine();
    machine.fullListing = [offlineListing(machine, "offline-session-a", "done")];
    const { deps, runner } = tickDeps(machine, [PreferenceKey.WatchRestoreSessions], 1.5 * BYTES_PER_GB);
    const snapshot = runWatchTick(deps);
    expect(runner.calls.some((call) => call.args[0] === "respawn")).toBe(false);
    expect(snapshot.restoreSessions?.decisions[0].reason).toContain("below 2 GB");
  });

  it("arms an unwatched pull request under the job that opened it and reports one with no owner", () => {
    const machine = buildMachine();
    machine.authoredPullRequests = [
      { repository: { nameWithOwner: "o/r" }, number: 7, url: "https://github.com/o/r/pull/7", updatedAt: new Date(NOW_MS - 60_000).toISOString() },
      { repository: { nameWithOwner: "o/r" }, number: 8, url: "https://github.com/o/r/pull/8", updatedAt: new Date(NOW_MS - 60_000).toISOString() },
    ];
    mkdirSync(join(machine.paths.claudeJobsDir, "job00001"), { recursive: true });
    writeFileSync(
      join(machine.paths.claudeJobsDir, "job00001", "state.json"),
      JSON.stringify({ sessionId: "opening-session", children: [{ kind: "pr", href: "https://github.com/o/r/pull/7" }] }),
    );
    const { deps, launches } = tickDeps(machine, [PreferenceKey.WatchArmPullRequests]);
    const snapshot = runWatchTick(deps);
    expect(launches).toEqual([["o/r#7", "opening-session"]]);
    expect(snapshot.armPullRequests?.decisions.map((decision) => [decision.number, decision.action])).toEqual([
      [7, PullRequestArmAction.Armed],
      [8, PullRequestArmAction.NoOwner],
    ]);
    expect(snapshot.findings.map((finding) => finding.code)).toContain(WatchFindingCode.PullRequestUnowned);
    expect(JSON.parse(readFileSync(join(machine.paths.slotsDir, "r-pr7", "prs.json"), "utf-8"))[0].url).toBe("https://github.com/o/r/pull/7");
    expect(readEvents(machine.paths.watchDir)).toContainEqual(expect.objectContaining({ kind: WatchEventKind.PullRequestArmed, subject: "o/r#7" }));
  });

  it("monitors the local E2E slot read-only: logs the holder once and flags it occupied idle past the window", () => {
    const machine = buildMachine();
    const lockFile = join(machine.paths.muggleDataDir, "local-execution.lock");
    const lockState = {
      holders: [],
      sessionHold: { sessionKey: machine.projectCwd, heldUntil: NOW_MS - 60_000 + 2 * 60_000 },
      holderCwd: "",
      holderPids: [],
      acquiredAt: 0,
      waiters: [],
    };
    const ledgerDir = join(machine.paths.muggleDataDir, "service-stack");
    mkdirSync(ledgerDir, { recursive: true });
    const lease = { cwd: machine.projectCwd, label: "csv export", needs: [], grantedAt: NOW_MS - 30 * 60_000, lastSeenAt: NOW_MS - 20 * 60_000, lastRunEndedAt: NOW_MS - 20 * 60_000 };
    writeFileSync(join(ledgerDir, "generation-000000000003.json"), JSON.stringify({ leases: [lease], queue: [{ cwd: join(machine.projectCwd, "..", "other") }], portFreedAt: {} }));
    writeFileSync(lockFile, JSON.stringify(lockState));
    const lockBefore = readFileSync(lockFile, "utf-8");
    const { deps, runner } = tickDeps(machine, [PreferenceKey.WatchMonitorLocalE2e]);
    const snapshot = runWatchTick(deps);
    expect(snapshot.localE2e).toMatchObject({ activity: LocalE2eActivity.Idle, isOccupiedIdle: true, queueLength: 1 });
    expect(snapshot.localE2e?.holder?.label).toBe("csv export");
    expect(snapshot.findings.map((finding) => finding.code)).toContain(WatchFindingCode.LocalE2eOccupiedIdle);
    runWatchTick({ ...deps, nowMs: NOW_MS + 60_000 });
    const localEvents = readEvents(machine.paths.watchDir).filter((event) => event.kind.startsWith("local-e2e"));
    expect(localEvents.map((event) => event.kind)).toEqual([WatchEventKind.LocalE2eAcquired]);
    expect(readFileSync(lockFile, "utf-8")).toBe(lockBefore);
    expect(runner.calls.some((call) => call.args.includes("stop") || call.args.includes("release"))).toBe(false);
  });

  it("wakes an offline session whose work the low-memory reaper killed, once memory is back, and only once", () => {
    const machine = buildMachine();
    const sessionId = "reaped-session-01";
    const transcriptDir = join(machine.paths.claudeProjectsDir, "repo");
    mkdirSync(transcriptDir, { recursive: true });
    const reapNotice = {
      type: "user",
      origin: { kind: "task-notification" },
      message: {
        role: "user",
        content:
          "<task-notification>\n<task-id>b5fzo8j91</task-id>\n<status>killed</status>\n<summary>Background command " +
          '"node server.mjs" was stopped because the system is running low on memory</summary>\n</task-notification>',
      },
    };
    writeFileSync(join(transcriptDir, `${sessionId}.jsonl`), `${JSON.stringify({ cwd: machine.projectCwd })}\n${JSON.stringify(reapNotice)}\n`);
    machine.fullListing = [offlineListing(machine, sessionId, "done")];
    const { deps, runner } = tickDeps(machine, [PreferenceKey.WatchRestartReapedWork]);
    const lowMemory = runWatchTick({ ...deps, readFreeMemoryBytes: () => 1.5 * BYTES_PER_GB });
    expect(lowMemory.reapedWork?.decisions.map((decision) => decision.action)).toEqual(["wait-for-memory"]);
    expect(runner.calls.some((call) => call.args[0] === "--resume")).toBe(false);
    const woken = runWatchTick(deps);
    expect(woken.reapedWork?.decisions[0]).toMatchObject({ action: "wake", noticeKey: "b5fzo8j91" });
    expect(runner.calls.filter((call) => call.args[0] === "--resume").map((call) => call.args[1])).toEqual([sessionId]);
    expect(runWatchTick({ ...deps, nowMs: NOW_MS + 60_000 }).reapedWork?.decisions).toEqual([]);
  });

  // An offline session whose job record says it stopped with work left, 11 minutes after its last turn.
  function addSlackingSession(machine: Machine, sessionId: string, nextStep: string): void {
    const transcriptDir = join(machine.paths.claudeProjectsDir, "repo");
    mkdirSync(transcriptDir, { recursive: true });
    const lastTurn = {
      type: "assistant",
      timestamp: new Date(NOW_MS - 11 * 60_000).toISOString(),
      cwd: machine.projectCwd,
      message: { role: "assistant", content: "Stopping here." },
    };
    writeFileSync(join(transcriptDir, `${sessionId}.jsonl`), `${JSON.stringify(lastTurn)}\n`);
    const jobDir = join(machine.paths.claudeJobsDir, sessionId.slice(0, 8));
    mkdirSync(jobDir, { recursive: true });
    const jobState = { sessionId: sessionId, name: "csv export", cwd: machine.projectCwd, state: "working", detail: nextStep };
    writeFileSync(join(jobDir, "state.json"), JSON.stringify(jobState));
    machine.fullListing.push(offlineListing(machine, sessionId, "working"));
  }

  it("nudges a slacking session twice at most, then raises one alert that leaves its next step out", () => {
    const machine = buildMachine();
    addSlackingSession(machine, "slacking-session", "start the Key Vault build");
    const { deps, runner } = tickDeps(machine, [PreferenceKey.WatchNudgeSessions]);
    const notices: string[] = [];
    const tickAt = (minutes: number) => runWatchTick({ ...deps, nowMs: NOW_MS + minutes * 60_000, notify: (_title, lines) => void notices.push(...lines) });
    const resumes = () => runner.calls.filter((call) => call.args[0] === "--resume");
    expect(tickAt(0).nudges?.decisions).toMatchObject([{ sessionId: "slacking-session", action: "nudge", outcome: "resumed" }]);
    expect(resumes()).toHaveLength(1);
    expect(resumes()[0].args[1]).toBe("slacking-session");
    expect(resumes()[0].args[3]).toContain('Your last recorded next step was: "start the Key Vault build".');
    tickAt(20);
    expect(resumes()).toHaveLength(2);
    expect(notices).toEqual([]);
    expect(tickAt(40).findings.map((finding) => finding.code)).toEqual([WatchFindingCode.SessionStalled]);
    tickAt(60);
    expect(resumes()).toHaveLength(2);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("csv export");
    expect(notices[0]).not.toContain("Key Vault");
    expect(readEvents(machine.paths.watchDir).filter((event) => event.kind === WatchEventKind.Nudged)).toHaveLength(2);
  });

  it.each<[string, (machine: Machine) => void]>([
    ["took a turn", (machine) => appendFileSync(join(machine.paths.claudeProjectsDir, "repo", "slacking-session.jsonl"), `${JSON.stringify({ type: "user", timestamp: new Date(NOW_MS).toISOString(), message: { role: "user", content: "go on" } })}\n`)],
    ["declared itself done", (machine) => void (machine.fullListing = [offlineListing(machine, "slacking-session", "done")])],
  ])("leaves a session alone that %s after the pass judged it", (_, change) => {
    const machine = buildMachine();
    addSlackingSession(machine, "slacking-session", "start the build");
    const { deps, runner } = tickDeps(machine, [PreferenceKey.WatchNudgeSessions]);
    const runCommand: WatchTickDeps["runCommand"] = (executable, args, options) => {
      // The trust probe is the last thing a nudge does before it looks again.
      if (args[0] === "--bg") change(machine);
      return deps.runCommand(executable, args, options);
    };
    const snapshot = runWatchTick({ ...deps, runCommand: runCommand });
    expect(snapshot.nudges?.decisions.map((decision) => decision.action)).toEqual(["wait"]);
    expect(runner.calls.some((call) => call.args[0] === "--resume")).toBe(false);
  });

  it("nudges nobody while the switch is off, and still lists the session as slacking", () => {
    const machine = buildMachine();
    addSlackingSession(machine, "slacking-session", "start the build");
    const { deps, runner } = tickDeps(machine, []);
    expect(runWatchTick(deps).nudges).toBeUndefined();
    expect(runner.calls.some((call) => call.args[0] === "--resume")).toBe(false);
    expect(readRegister(machine.paths.watchDir).entries.map((entry) => entry.health)).toEqual([SessionHealth.Slacking]);
  });

  it("aligns a mismatched claude.ai title by recording the local name, then restarting the idle session", () => {
    const machine = buildMachine();
    const sessionId = "titled-session-01";
    const transcriptDir = join(machine.paths.claudeProjectsDir, "repo");
    mkdirSync(transcriptDir, { recursive: true });
    const transcriptPath = join(transcriptDir, `${sessionId}.jsonl`);
    writeFileSync(transcriptPath, `${JSON.stringify({ cwd: machine.projectCwd })}\n${JSON.stringify({ type: "custom-title", customTitle: "old title" })}\n`);
    mkdirSync(machine.paths.claudeSessionRegistryDir, { recursive: true });
    writeFileSync(join(machine.paths.claudeSessionRegistryDir, "90.json"), JSON.stringify({ pid: 90, sessionId: sessionId, status: "idle" }));
    const { deps, runner } = tickDeps(machine, [PreferenceKey.WatchAlignTitles]);
    const listingRunner = deps.runCommand;
    deps.runCommand = (executable, args, options) =>
      executable === "claude" && args[0] === "agents" && !args.includes("--all")
        ? succeeded(JSON.stringify([{ id: "titled-s", sessionId: sessionId, cwd: machine.projectCwd, kind: "background", status: "idle", name: "csv export" }]))
        : listingRunner(executable, args, options);
    const snapshot = runWatchTick(deps);
    expect(snapshot.alignTitles?.titledSessionIds).toEqual([sessionId]);
    expect(readFileSync(transcriptPath, "utf-8").trim().split("\n").pop()).toContain('"customTitle":"csv export"');
    expect(runner.calls.filter((call) => call.args[0] === "respawn").map((call) => call.args[1])).toEqual(["titled-s"]);
    expect(readEvents(machine.paths.watchDir)).toContainEqual(expect.objectContaining({ kind: WatchEventKind.TitleAligned }));
  });
});
