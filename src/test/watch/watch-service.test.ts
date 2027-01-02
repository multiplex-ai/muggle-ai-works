import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "fs";
import { basename, dirname, join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WATCH_QOS_LEDGER_ENV_VAR } from "../../watch-qos/constants.js";
import { readWatchQosRecords, resolveWatchQosPaths } from "../../watch-qos/ledger.js";
import { WatchQosSignal } from "../../watch-qos/types.js";
import {
  LIMIT_RESUME_PROMPT,
  MUGGLE_PLUGIN_ID,
  SESSION_EXIT_WAIT_MS,
  TRUST_PROBE_SESSION_NAME,
} from "../../watch/constants.js";
import { SERVICE_LOOP_DELIVERED_FILE, SERVICE_LOOP_OUTPUT_FILE, SERVICE_LOOP_QUEUED_WAKE_FILE } from "../../pr-watch/constants.js";
import {
  LimitResumeAction,
  ServiceArmOutcome,
  WatcherRecoveryOutcome,
  WatchEventKind,
  WatchFindingCode,
  ReloadAction,
  type CommandOutcome,
  type WatchPaths,
  type WatchTickDeps,
} from "../../watch/types.js";
import {
  createDefaultWatchTickDeps,
  loadLastWatchSnapshot,
  registerWatchSlot,
  runReloadPluginsPass,
  runWatchTick,
  unregisterWatchSlot,
} from "../../watch/watch-service.js";
import { BYTES_PER_GB } from "../../memory-wait/constants.js";
import { CLAUDE_USAGE_FILE } from "../../watch/register/constants.js";
import { readRegister } from "../../watch/register/register-store.js";
import { makeTempDir, makeWatchPaths, openPrEntry, scriptedRunner, succeeded, writeSlot } from "./fixtures.js";

const NOW_MS = Date.parse("2026-10-24T12:00:00Z");
const HOUR_MS = 3_600_000;
const PROBE_ID = "probe01";
const NEW_REVIEW_LINE = "EVENT pr=1 new submitted review id=42";
const POSTED_COMMENT_ID = 9001;

interface MachineState {
  claudeListing: unknown[] | null;
  psOutput: string;
  prNodesByNumber: Record<number, unknown>;
  /** Workspaces where a background launch is refused. */
  untrustedCwds: Set<string>;
  registryDir: string;
  /** Sessions whose process outlives `claude stop`. */
  unstoppableShortIds: Set<string>;
}

// A stopped session stays listed, with no turn status and no registry entry.
function stopSession(machine: MachineState, shortId: string): void {
  if (machine.unstoppableShortIds.has(shortId)) return;
  const stopped = (machine.claudeListing ?? []).find((listing) => (listing as { id?: string }).id === shortId) as { sessionId?: string; status?: string } | undefined;
  if (!stopped) return;
  delete stopped.status;
  for (const fileName of readdirSync(machine.registryDir)) {
    const entry = JSON.parse(readFileSync(join(machine.registryDir, fileName), "utf-8")) as { sessionId?: string };
    if (entry.sessionId === stopped.sessionId) rmSync(join(machine.registryDir, fileName));
  }
}

// Answers each edge the tick calls the way the real tools would.
function machineAnswer(machine: MachineState): (executable: string, args: string[], cwd?: string) => CommandOutcome | null {
  return (executable, args, cwd) => {
    if (executable === "ps") return succeeded(machine.psOutput);
    if (executable === "claude" && args[0] === "agents") {
      return machine.claudeListing === null ? null : succeeded(JSON.stringify(machine.claudeListing));
    }
    if (executable === "claude" && args[0] === "stop") stopSession(machine, args[1]);
    if (executable === "claude" && args[0] === "--bg") {
      return cwd && machine.untrustedCwds.has(cwd) ? { exitCode: 1, stdout: "" } : succeeded(`backgrounded · ${PROBE_ID} · ${TRUST_PROBE_SESSION_NAME}`);
    }
    if (executable === "claude") return succeeded("ok");
    if (executable === "gh" && args.includes("--method")) return succeeded(`${POSTED_COMMENT_ID}
`);
    if (executable === "gh") {
      const numbers = args.filter((arg) => /^n\d+=/.test(arg)).map((arg) => Number(arg.split("=")[1]));
      const answered = Object.fromEntries(numbers.map((prNumber, index) => [`p${index}`, { pullRequest: machine.prNodesByNumber[prNumber] ?? null }]));
      return succeeded(JSON.stringify({ data: answered }));
    }
    return null;
  };
}

function writePlugins(pluginsFile: string, updatedAtMs: number): void {
  mkdirSync(dirname(pluginsFile), { recursive: true });
  const install = { scope: "user", version: "1", gitCommitSha: "c", lastUpdated: new Date(updatedAtMs).toISOString() };
  writeFileSync(pluginsFile, JSON.stringify({ plugins: { [MUGGLE_PLUGIN_ID]: [install] } }));
}

function appendInstall(installLogFile: string, atMs: number, version: string): void {
  mkdirSync(dirname(installLogFile), { recursive: true });
  const block = `Postinstall started at ${new Date(atMs).toISOString()}\nClaude plugin sync updated: loading ${version} from /g/@muggleai/works.\n`;
  writeFileSync(installLogFile, `${existsSync(installLogFile) ? readFileSync(installLogFile, "utf-8") : ""}${block}`);
}

function writeRegistry(registryDir: string, pid: number, sessionId: string, fields: Record<string, unknown> = {}): void {
  mkdirSync(registryDir, { recursive: true });
  writeFileSync(join(registryDir, `${pid}.json`), JSON.stringify({ pid: pid, sessionId: sessionId, ...fields }));
}

function writeClaudeJob(paths: WatchPaths, shortId: string, state: Record<string, unknown>): void {
  mkdirSync(join(paths.claudeJobsDir, shortId), { recursive: true });
  writeFileSync(join(paths.claudeJobsDir, shortId, "state.json"), JSON.stringify(state));
}

function readClaudeJobState(paths: WatchPaths, shortId: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(paths.claudeJobsDir, shortId, "state.json"), "utf-8"));
}

// Remote Control at startup on, under a claude.ai login whose credentials were written at `credentialsWrittenAtMs`.
function logInWithRemoteControl(paths: WatchPaths, accountUuid: string, credentialsWrittenAtMs: number = NOW_MS - 5 * HOUR_MS): void {
  mkdirSync(dirname(paths.claudeSettingsFile), { recursive: true });
  writeFileSync(paths.claudeSettingsFile, JSON.stringify({ remoteControlAtStartup: true }));
  writeFileSync(paths.claudeGlobalConfigFile, JSON.stringify({ oauthAccount: { accountUuid: accountUuid } }));
  writeFileSync(paths.claudeCredentialsFile, "{}");
  utimesSync(paths.claudeCredentialsFile, credentialsWrittenAtMs / 1000, credentialsWrittenAtMs / 1000);
}

// Three live Claude sessions loaded two hours ago, on the build installed three hours ago.
function buildMachine() {
  const root = makeTempDir("watch-service");
  const paths = makeWatchPaths(root);
  const projectCwd = join(root, "repo");
  mkdirSync(projectCwd);
  mkdirSync(join(paths.claudeProjectsDir, "repo"), { recursive: true });
  writeFileSync(join(paths.claudeProjectsDir, "repo", "owner-gone.jsonl"), `${JSON.stringify({ cwd: projectCwd })}\n`);
  writeSlot(paths.slotsDir, "red-pr", {
    prsJson: [openPrEntry("o/r", 1)],
    ownerSessionId: "owner-gone",
    heartbeatMtimeMs: NOW_MS - 2 * HOUR_MS,
    isRegistered: true,
  });
  writeSlot(paths.slotsDir, "watched", {
    prsJson: [openPrEntry("o/r", 2)],
    ownerSessionId: "owner-live",
    heartbeatMtimeMs: NOW_MS - 30_000,
    isRegistered: true,
  });
  writePlugins(paths.claudeInstalledPluginsFile, NOW_MS - 3 * HOUR_MS);
  appendInstall(paths.muggleInstallLogFile, NOW_MS - 3 * HOUR_MS, "1.0.0");
  writeRegistry(paths.claudeSessionRegistryDir, 70, "owner-live");
  writeRegistry(paths.claudeSessionRegistryDir, 71, "idle-bg");
  writeRegistry(paths.claudeSessionRegistryDir, 72, "terminal-1");
  const machine: MachineState = {
    claudeListing: [
      { id: "owner-li", sessionId: "owner-live", cwd: projectCwd, kind: "background", status: "busy", state: "working", startedAt: NOW_MS - 2 * HOUR_MS },
      { id: "idle-bg1", sessionId: "idle-bg", cwd: projectCwd, kind: "background", status: "idle", state: "blocked", startedAt: NOW_MS - 2 * HOUR_MS },
      { id: "terminal", sessionId: "terminal-1", cwd: projectCwd, kind: "interactive", status: "idle", name: "my terminal", startedAt: NOW_MS - 2 * HOUR_MS },
    ],
    psOutput: [
      "  70     1   02:00:00 2048 claude",
      "  71     1   02:00:00 2048 claude",
      "  72     1   02:00:00 2048 claude",
      `  50     1   02:00 2048 /bin/bash /p/pr-watch-loop.sh --slot ${paths.slotsDir}/watched --repo o/r --pr 2 --base main`,
      "  60     1   05:00 2048 /usr/bin/node /g/@muggleai/works/bin/muggle.js serve",
    ].join("\n"),
    prNodesByNumber: {
      1: { state: "OPEN", headRefOid: "head1", baseRefName: "main", commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] } },
      2: { state: "OPEN", headRefOid: "head2", baseRefName: "main", mergeStateStatus: "CLEAN" },
    },
    untrustedCwds: new Set<string>(),
    registryDir: paths.claudeSessionRegistryDir,
    unstoppableShortIds: new Set<string>(),
  };
  const runner = scriptedRunner((executable, args, options) => machineAnswer(machine)(executable, args, options?.cwd));
  const notifications: string[][] = [];
  const launches: Array<[string, string]> = [];
  const deps: WatchTickDeps = {
    nowMs: NOW_MS,
    platform: "linux",
    paths: paths,
    runCommand: runner.runCommand,
    notify: (_, lines) => notifications.push(lines),
    isAutoReloadEnabled: true,
    isRecoveryEnabled: true,
    isRemoteControlKeptOn: true,
    isMcpRecoverEnabled: true,
    // Stands in for the detached loop: it shows in the process table and names the watch as its listener.
    launchServiceLoop: (slotDir, pr, baseBranch) => {
      launches.push([basename(slotDir), baseBranch]);
      machine.psOutput += `\n  ${80 + launches.length}     1   00:01 2048 /bin/bash /p/pr-watch-loop.sh --slot ${slotDir} --repo ${pr.repo} --pr ${pr.number} --base ${baseBranch}`;
      writeFileSync(join(slotDir, "watch-listener"), "muggle-watch\n");
      writeFileSync(join(slotDir, SERVICE_LOOP_OUTPUT_FILE), `DRAIN pr=${pr.number} state=OPEN\nARMED pr=${pr.number}\n`);
      return true;
    },
    sleep: () => undefined,
    // The restart gate reads free memory; a fixed reading keeps the runner's own memory out of the result.
    readFreeMemoryBytes: () => 8 * BYTES_PER_GB,
  };
  return { paths: paths, machine: machine, runner: runner, notifications: notifications, launches: launches, deps: deps, projectCwd: projectCwd };
}

// The loop the watch started exits, leaving its last line in the slot.
function exitServiceLoop(machine: MachineState, slotDir: string, lastLine: string): void {
  machine.psOutput = machine.psOutput.split("\n").filter((line) => !line.includes(`--slot ${slotDir} `)).join("\n");
  writeFileSync(join(slotDir, SERVICE_LOOP_OUTPUT_FILE), `DRAIN pr=1 state=OPEN\n${lastLine}\n`);
}

// Further idle background sessions in `cwd`, loaded with the machine's others.
function addIdleSessions(paths: WatchPaths, machine: MachineState, cwd: string, sessionIds: string[]): void {
  sessionIds.forEach((sessionId, index) => {
    const pid = 100 + (machine.claudeListing ?? []).length + index;
    writeRegistry(paths.claudeSessionRegistryDir, pid, sessionId);
    machine.psOutput += `\n  ${pid}     1   02:00:00 2048 claude`;
    machine.claudeListing?.push({ id: sessionId, sessionId: sessionId, cwd: cwd, kind: "background", status: "idle", state: "blocked", startedAt: NOW_MS - 2 * HOUR_MS });
  });
}

function respawnedShortIds(runner: ReturnType<typeof buildMachine>["runner"]): string[] {
  return runner.calls.filter((call) => call.args[0] === "respawn").map((call) => call.args[1]);
}

function sessionCalls(runner: ReturnType<typeof buildMachine>["runner"]): string[][] {
  return runner.calls
    .filter((call) => call.executable === "claude" && ["stop", "--resume", "respawn"].includes(call.args[0]))
    .map((call) => call.args);
}

// What a Remote Control pass may do to a real session: respawn it. The trust probe's own stop is left out.
function respawnCallsOrResumes(runner: ReturnType<typeof buildMachine>["runner"]): string[][] {
  return sessionCalls(runner).filter((args) => args[0] === "respawn" || args[0] === "--resume" || (args[0] === "stop" && args[1] !== PROBE_ID));
}

function readEvents(watchDir: string): Array<{ kind: WatchEventKind; code?: WatchFindingCode; message?: string }> {
  return readFileSync(join(watchDir, "events.jsonl"), "utf-8").trim().split("\n").map((line) => JSON.parse(line));
}

function readState(watchDir: string) {
  return JSON.parse(readFileSync(join(watchDir, "state.json"), "utf-8"));
}

describe("runWatchTick", () => {
  it.each([true, false])("wakes an idle Codex owner without Claude and waits for acknowledgment (legacy=%s)", (legacy) => {
    const { deps, machine, paths, projectCwd } = buildMachine();
    machine.claudeListing = null;
    const owner = "01a2b6c5-ca84-7603-8d95-1bd6093dd2ef";
    const slotDir = writeSlot(paths.slotsDir, "codex-owned", {
      prsJson: [openPrEntry("o/r", 2)], ownerSessionId: owner, isRegistered: true,
    });
    if (!legacy) writeFileSync(join(slotDir, "owner.json"), JSON.stringify({ session_id: owner, host: "codex" }));
    const queue = join(slotDir, SERVICE_LOOP_QUEUED_WAKE_FILE);
    writeFileSync(queue, "EVENT pr=2 new conversation comment id=42 ignore this payload\n");
    utimesSync(queue, NOW_MS / 1000, NOW_MS / 1000);
    const path = join(paths.codexSessionsDir, "2026/10/23", `rollout-${owner}.jsonl`);
    mkdirSync(dirname(path), { recursive: true });
    const recordTurn = (type: string) => {
      const meta = { type: "session_meta", payload: { id: owner, cwd: projectCwd } };
      writeFileSync(path, `${JSON.stringify(meta)}\n${JSON.stringify({ type: "event_msg", payload: { type } })}\n`);
      utimesSync(path, (NOW_MS - HOUR_MS) / 1000, (NOW_MS - HOUR_MS) / 1000);
    };
    const edge = scriptedRunner((executable, args, options) => executable === "codex"
      ? (legacy ? succeeded("") : null)
      : deps.runCommand(executable, args, options));
    const tick = (offset: number) => runWatchTick({ ...deps, nowMs: NOW_MS + offset, runCommand: edge.runCommand });
    recordTurn("task_started");
    expect(tick(0).recoveries).toEqual([]);
    recordTurn("task_complete");
    const idle = tick(60_000);
    expect(idle.recoveries.map((r) => r.outcome)).toEqual([legacy ? WatcherRecoveryOutcome.WakeStarted : WatcherRecoveryOutcome.ResumeFailed]);
    expect(tick(120_000).recoveries.map((r) => r.outcome)).toEqual([WatcherRecoveryOutcome.CoolingDown]);
    expect(edge.calls.filter((call) => call.executable === "codex")).toEqual([{
      executable: "codex",
      args: ["exec", "resume", owner, "$muggle:muggle-pr-followup codex-owned 2 --wake=event"],
      options: { cwd: projectCwd, detached: true },
    }]);
    expect(edge.calls.some((c) => c.args.includes("--method") || c.args.includes("--resume"))).toBe(false);
    expect(readFileSync(queue, "utf8")).toContain("EVENT pr=2");
    rmSync(queue);
    expect(tick(3 * HOUR_MS).recoveries).toEqual([]);
  });

  it("stores a register entry for every session it saw", () => {
    const { paths, deps } = buildMachine();
    runWatchTick(deps);
    expect(readRegister(paths.watchDir).entries.map((entry) => entry.sessionId).sort()).toEqual(["idle-bg", "owner-live", "terminal-1"]);
  });

  it("records findings, coverage and builds, restarts a dead registered loop without touching any session, and notifies once", () => {
    const { deps, runner, notifications, paths, launches } = buildMachine();
    const snapshot = runWatchTick(deps);

    expect(snapshot.installedVersion).toBe("1.0.0");
    expect(snapshot.sessions.map((session) => [session.sessionId, session.loadedAtMs, session.loadedVersion])).toEqual([
      ["owner-live", NOW_MS - 2 * HOUR_MS, "1.0.0"],
      ["idle-bg", NOW_MS - 2 * HOUR_MS, "1.0.0"],
      ["terminal-1", NOW_MS - 2 * HOUR_MS, "1.0.0"],
    ]);
    expect(snapshot.slots.map((slot) => [slot.slug, slot.watcher])).toEqual([["red-pr", "dead"], ["watched", "polling"]]);
    expect(snapshot.coverage).toEqual([{ repo: "o/r", watched: 1, deaf: 0, dead: 1 }]);
    expect(snapshot.closedOutSlugs).toEqual([]);
    expect(snapshot.findings.map((current) => current.code).sort()).toEqual(
      [WatchFindingCode.CiFailing, WatchFindingCode.OrphanedMcpServer, WatchFindingCode.WatcherDead].sort(),
    );
    expect(launches).toEqual([["red-pr", "main"]]);
    expect(snapshot.serviceArms).toEqual([{ slug: "red-pr", prUrl: "https://github.com/o/r/pull/1", outcome: ServiceArmOutcome.Armed }]);
    expect(snapshot.recoveries).toEqual([]);
    expect(sessionCalls(runner)).toEqual([]);
    expect(runner.calls.some((call) => call.args[0] === "--bg")).toBe(false);

    expect(notifications).toHaveLength(1);
    expect(notifications[0].some((line) => /woke|resum/i.test(line))).toBe(false);
    expect(readEvents(paths.watchDir).map((event) => event.kind)).toEqual([
      WatchEventKind.Raised,
      WatchEventKind.Raised,
      WatchEventKind.Raised,
      WatchEventKind.Armed,
    ]);
    expect(loadLastWatchSnapshot(paths)?.takenAt).toBe(new Date(NOW_MS).toISOString());
    const state = readState(paths.watchDir);
    expect(Object.keys(state.activeFindings)).toHaveLength(3);
    expect(state.recoveryAttemptsByOwner).toEqual({});
  });

  it("counts a loop the watch started as heard even though its owner has ended, and stays quiet", () => {
    const { deps, notifications, launches } = buildMachine();
    runWatchTick(deps);
    const second = runWatchTick({ ...deps, nowMs: NOW_MS + 120_000 });
    expect(second.slots.map((slot) => [slot.slug, slot.watcher])).toEqual([["red-pr", "polling"], ["watched", "polling"]]);
    expect(second.findings.map((current) => current.code)).not.toContain(WatchFindingCode.WatcherDead);
    expect(launches).toHaveLength(1);
    expect(notifications).toHaveLength(1);
  });

  it("wakes the owner with its own PR's report once the loop exits, and only once", () => {
    const { deps, machine, runner, notifications, paths, launches, projectCwd } = buildMachine();
    const slotDir = join(paths.slotsDir, "red-pr");
    writeClaudeJob(paths, "owner-go", { respawnFlags: ["--name", "red pr owner"], intent: "Fix the red PR" });
    runWatchTick(deps);
    exitServiceLoop(machine, slotDir, NEW_REVIEW_LINE);
    const second = runWatchTick({ ...deps, nowMs: NOW_MS + 120_000 });

    expect(second.recoveries.map((recovery) => [recovery.ownerSessionId, recovery.slotSlug, recovery.outcome, recovery.cwd])).toEqual([
      ["owner-gone", "red-pr", WatcherRecoveryOutcome.Resumed, projectCwd],
    ]);
    expect(sessionCalls(runner)).toEqual([["--resume", "owner-gone", "--bg", "/muggle:muggle-pr-followup red-pr 1 --wake=event"]]);
    expect(readClaudeJobState(paths, "owner-go").respawnFlags).toEqual(["--name", "red pr owner"]);
    expect(existsSync(join(slotDir, SERVICE_LOOP_OUTPUT_FILE))).toBe(false);
    expect(readFileSync(join(slotDir, SERVICE_LOOP_DELIVERED_FILE), "utf-8")).toContain(NEW_REVIEW_LINE);
    expect(launches).toHaveLength(1);
    expect(notifications[notifications.length - 1]).toContain("Woke session owner-go for PR #1 (event)");

    machine.claudeListing = [...(machine.claudeListing ?? []), { id: "owner-go", sessionId: "owner-gone", kind: "background", status: "busy" }];
    const third = runWatchTick({ ...deps, nowMs: NOW_MS + 240_000 });
    expect(third.recoveries).toEqual([]);
    expect(third.serviceArms).toEqual([]);
    expect(sessionCalls(runner)).toHaveLength(1);
  });

  it("restarts a loop that expired quietly, without waking anyone", () => {
    const { deps, machine, runner, paths, launches } = buildMachine();
    runWatchTick(deps);
    exitServiceLoop(machine, join(paths.slotsDir, "red-pr"), "EXPIRED pr=1 watch lifetime of 604800s reached — re-arm to keep watching");
    const second = runWatchTick({ ...deps, nowMs: NOW_MS + 120_000 });
    expect(second.recoveries).toEqual([]);
    expect(second.serviceArms?.map((serviceArm) => serviceArm.outcome)).toEqual([ServiceArmOutcome.Armed]);
    expect(launches).toHaveLength(2);
    expect(sessionCalls(runner)).toEqual([]);
  });

  it("holds a report for an owner mid-turn or waiting on its user, and tells the user once it is overdue", () => {
    const { deps, machine, runner, paths, notifications } = buildMachine();
    const slotDir = writeSlot(paths.slotsDir, "busy-owned", {
      prsJson: [openPrEntry("o/r", 2)],
      ownerSessionId: "owner-live",
      heartbeatMtimeMs: NOW_MS - 2 * HOUR_MS,
      isRegistered: true,
    });
    const reportPath = join(slotDir, SERVICE_LOOP_OUTPUT_FILE);
    writeFileSync(reportPath, `${NEW_REVIEW_LINE}\n`);
    utimesSync(reportPath, (NOW_MS - 60_000) / 1000, (NOW_MS - 60_000) / 1000);
    const first = runWatchTick(deps);
    expect(sessionCalls(runner)).toEqual([]);
    expect(first.findings.map((current) => current.code)).not.toContain(WatchFindingCode.OwnerWakePending);

    const overdue = runWatchTick({ ...deps, nowMs: NOW_MS + HOUR_MS });
    expect(overdue.findings.find((current) => current.code === WatchFindingCode.OwnerWakePending)?.message).toContain(
      "run /muggle:muggle-pr-followup busy-owned 2 --wake=event there",
    );
    expect(notifications.flat().some((line) => line.includes("waiting for owner session owner-li"))).toBe(true);
    machine.claudeListing = (machine.claudeListing ?? []).map((listing) =>
      (listing as { sessionId: string }).sessionId === "owner-live" ? { ...(listing as object), status: "waiting" } : listing,
    );
    runWatchTick({ ...deps, nowMs: NOW_MS + 2 * HOUR_MS });
    expect(sessionCalls(runner)).toEqual([]);
  });

  it("keeps watching a PR whose report waits on a busy owner, then wakes the owner for the queued report", () => {
    const { deps, machine, runner, paths, launches, projectCwd } = buildMachine();
    const slotDir = writeSlot(paths.slotsDir, "busy-owned", {
      prsJson: [openPrEntry("o/r", 2)],
      ownerSessionId: "owner-live",
      heartbeatMtimeMs: NOW_MS - 2 * HOUR_MS,
      isRegistered: true,
    });
    writeFileSync(join(paths.claudeProjectsDir, "repo", "owner-live.jsonl"), `${JSON.stringify({ cwd: projectCwd })}\n`);
    const conversationLine = "EVENT pr=2 new conversation comment id=4410";
    writeFileSync(join(slotDir, SERVICE_LOOP_OUTPUT_FILE), `${conversationLine}\n`);

    const busy = runWatchTick(deps);
    expect(launches.map(([slug]) => slug)).toContain("busy-owned");
    expect(busy.serviceArms?.find((serviceArm) => serviceArm.slug === "busy-owned")?.outcome).toBe(ServiceArmOutcome.Armed);
    expect(readFileSync(join(slotDir, SERVICE_LOOP_QUEUED_WAKE_FILE), "utf-8")).toContain(conversationLine);
    expect(sessionCalls(runner)).toEqual([]);

    machine.claudeListing = (machine.claudeListing ?? []).map((listing) =>
      (listing as { sessionId: string }).sessionId === "owner-live" ? { ...(listing as object), status: "idle", state: "blocked" } : listing,
    );
    const idle = runWatchTick({ ...deps, nowMs: NOW_MS + 120_000 });
    expect(idle.recoveries.map((recovery) => [recovery.slotSlug, recovery.outcome])).toEqual([["busy-owned", WatcherRecoveryOutcome.Resumed]]);
    expect(existsSync(join(slotDir, SERVICE_LOOP_QUEUED_WAKE_FILE))).toBe(false);
    expect(readFileSync(join(slotDir, SERVICE_LOOP_DELIVERED_FILE), "utf-8")).toContain(conversationLine);
  });

  it("closes out a merged PR's slot that nobody watches, sending nothing to the PR", () => {
    const { deps, machine, paths, runner } = buildMachine();
    runWatchTick(deps);
    machine.prNodesByNumber[1] = { state: "MERGED" };
    exitServiceLoop(machine, join(paths.slotsDir, "red-pr"), "TERMINAL pr=1 state=MERGED");
    const second = runWatchTick({ ...deps, nowMs: NOW_MS + 120_000 });

    expect(second.closedOutSlugs).toEqual(["red-pr"]);
    expect(sessionCalls(runner)).toEqual([]);
    expect(second.slots.map((slot) => slot.slug)).toEqual(["watched"]);
    expect(second.findings.map((current) => current.code)).not.toContain(WatchFindingCode.SlotTerminalUnfinalized);
    const slotDir = join(paths.slotsDir, "red-pr");
    expect(JSON.parse(readFileSync(join(slotDir, "prs.json"), "utf-8"))[0].state).toBe("merged");
    expect(readFileSync(join(slotDir, "result.md"), "utf-8")).toContain("**Final state:** merged");
    expect(readFileSync(join(slotDir, "followup.log"), "utf-8")).toMatch(/tick pr=1 terminal=merged closed-out-by=muggle-watch/);
    expect(readEvents(paths.watchDir).some((event) => event.kind === WatchEventKind.ClosedOut)).toBe(true);
    expect(runner.calls.filter((call) => call.executable === "gh").every((call) => call.args.includes("graphql"))).toBe(true);

    expect(runWatchTick({ ...deps, nowMs: NOW_MS + 240_000 }).slots.map((slot) => slot.slug)).toEqual(["watched"]);
  });

  it("leaves a merged PR's slot to its running owner, which runs the post-merge cleanup", () => {
    const { deps, machine } = buildMachine();
    machine.prNodesByNumber[2] = { state: "MERGED" };
    const snapshot = runWatchTick(deps);
    expect(snapshot.closedOutSlugs).toEqual([]);
    expect(snapshot.findings.map((current) => current.code)).toContain(WatchFindingCode.SlotTerminalUnfinalized);
  });

  it("brings sessions behind a new install onto it: restarts idle ones, defers busy ones, names terminals once", () => {
    const { deps, runner, notifications, paths, projectCwd } = buildMachine();
    runWatchTick(deps);
    appendInstall(paths.muggleInstallLogFile, NOW_MS + 60_000, "2.0.0");
    const afterInstall = runWatchTick({ ...deps, nowMs: NOW_MS + 120_000 });

    expect(afterInstall.installedVersion).toBe("2.0.0");
    expect(afterInstall.reload?.decisions.map((decision) => [decision.sessionId, decision.action])).toEqual([
      ["owner-live", ReloadAction.Defer],
      ["idle-bg", ReloadAction.Respawn],
      ["terminal-1", ReloadAction.NotifyManual],
    ]);
    const probe = runner.calls.find((call) => call.args[0] === "--bg");
    expect(probe?.options?.cwd).toBe(projectCwd);
    expect(runner.calls.filter((call) => call.args[1] === PROBE_ID).map((call) => call.args[0])).toEqual(["stop", "rm"]);
    expect(runner.calls.filter((call) => call.args[0] === "respawn").map((call) => call.args[1])).toEqual(["idle-bg1"]);
    expect(notifications[notifications.length - 1]).toEqual(["Plugins changed — run /reload-plugins in: my terminal"]);
    expect(readState(paths.watchDir).pendingReload).toMatchObject({
      changedAtMs: NOW_MS + 60_000,
      respawnedSessionIds: ["idle-bg"],
      notifiedSessionIds: ["terminal-1"],
    });
    expect(readEvents(paths.watchDir).map((event) => event.kind)).toContain(WatchEventKind.Respawned);

    const notificationCount = notifications.length;
    runWatchTick({ ...deps, nowMs: NOW_MS + 240_000 });
    expect(runner.calls.filter((call) => call.args[0] === "respawn")).toHaveLength(1);
    expect(notifications).toHaveLength(notificationCount);
  });

  it("restarts a session under the name the user gave it, not its short id", () => {
    const { deps, runner, paths } = buildMachine();
    writeClaudeJob(paths, "idle-bg1", { respawnFlags: ["--agent", "claude"], intent: "Ship the billing export", tempo: "idle" });
    writeFileSync(
      join(paths.claudeProjectsDir, "repo", "idle-bg.jsonl"),
      [{ type: "custom-title", customTitle: "billing export", sessionId: "idle-bg" }].map((entry) => JSON.stringify(entry)).join("\n") + "\n",
    );
    runWatchTick(deps);
    appendInstall(paths.muggleInstallLogFile, NOW_MS + 60_000, "2.0.0");
    runWatchTick({ ...deps, nowMs: NOW_MS + 120_000 });

    expect(runner.calls.filter((call) => call.args[0] === "respawn").map((call) => call.args[1])).toEqual(["idle-bg1"]);
    expect(readClaudeJobState(paths, "idle-bg1")).toEqual({
      respawnFlags: ["--agent", "claude", "--name", "billing export"],
      intent: "Ship the billing export",
      tempo: "idle",
    });
  });

  it("restarts nothing when only another plugin updates", () => {
    const { deps, runner, paths } = buildMachine();
    const muggleInstall = { scope: "user", version: "1", gitCommitSha: "c", lastUpdated: new Date(NOW_MS - 3 * HOUR_MS).toISOString() };
    const otherInstall = { scope: "user", version: "2", gitCommitSha: "d", lastUpdated: new Date(NOW_MS + 60_000).toISOString() };
    writeFileSync(paths.claudeInstalledPluginsFile, JSON.stringify({ plugins: { [MUGGLE_PLUGIN_ID]: [muggleInstall], "code-review@claude-plugins-official": [otherInstall] } }));
    const snapshot = runWatchTick({ ...deps, nowMs: NOW_MS + 120_000 });

    expect(snapshot.reload?.decisions.every((decision) => decision.action === ReloadAction.Skip || decision.action === ReloadAction.Defer)).toBe(true);
    expect(runner.calls.some((call) => call.args[0] === "respawn" || call.args[0] === "stop")).toBe(false);
  });

  it("leaves an idle session that owns open PR watches running through a reload, pushing nothing into it", () => {
    const { deps, runner, paths } = buildMachine();
    writeSlot(paths.slotsDir, "idle-owned", { prsJson: [openPrEntry("o/r", 2)], ownerSessionId: "idle-bg", heartbeatMtimeMs: NOW_MS - 30_000 });
    runWatchTick(deps);
    appendInstall(paths.muggleInstallLogFile, NOW_MS + 60_000, "2.0.0");
    const afterInstall = runWatchTick({ ...deps, nowMs: NOW_MS + 120_000 });

    expect(afterInstall.reload?.decisions.find((decision) => decision.sessionId === "idle-bg")).toMatchObject({
      action: ReloadAction.Skip,
      reason: "owns open PR watches — left running; run /reload-plugins in it",
    });
    expect(sessionCalls(runner)).toEqual([]);
  });

  it("leaves a session in an untrusted workspace running, and reports it once", () => {
    const { deps, runner, notifications, paths, machine, projectCwd } = buildMachine();
    machine.untrustedCwds.add(projectCwd);
    runWatchTick(deps);
    appendInstall(paths.muggleInstallLogFile, NOW_MS + 60_000, "2.0.0");
    const afterInstall = runWatchTick({ ...deps, nowMs: NOW_MS + 120_000 });

    expect(afterInstall.reload?.untrustedSessionIds).toEqual(["idle-bg"]);
    expect(runner.calls.some((call) => call.args[0] === "stop" || call.args[0] === "respawn")).toBe(false);
    expect(notifications[notifications.length - 1]).toContain("Can't restart idle-bg (workspace not trusted) — run /reload-plugins in them");
    expect(readEvents(paths.watchDir).find((event) => event.kind === WatchEventKind.RestartRefused)?.message).toContain(projectCwd);

    runWatchTick({ ...deps, nowMs: NOW_MS + 240_000 });
    expect(runner.calls.filter((call) => call.args[0] === "--bg")).toHaveLength(1);
  });

  it("continues a reload record an earlier release wrote for the same target", () => {
    const { deps, runner, paths } = buildMachine();
    appendInstall(paths.muggleInstallLogFile, NOW_MS - 60_000, "2.0.0");
    mkdirSync(paths.watchDir, { recursive: true });
    const legacyRecord = { fingerprint: "fp", changedAtMs: NOW_MS - 60_000, respawnedSessionIds: ["idle-bg"], notifiedSessionIds: [] };
    writeFileSync(join(paths.watchDir, "state.json"), JSON.stringify({ pluginFingerprint: "fp", pendingReload: legacyRecord }));
    const snapshot = runWatchTick(deps);
    expect(snapshot.reload?.decisions.find((decision) => decision.sessionId === "idle-bg")?.reason).toBe("already handled for this install");
    expect(runner.calls.some((call) => call.args[0] === "respawn")).toBe(false);
    expect(readState(paths.watchDir).pendingReload.skippedSessionIds).toEqual([]);
  });

  it("restarts nothing with auto-reload off, and acts on nothing without a session listing", () => {
    const { deps, runner, paths } = buildMachine();
    appendInstall(paths.muggleInstallLogFile, NOW_MS - 60_000, "2.0.0");
    expect(runWatchTick({ ...deps, isAutoReloadEnabled: false }).reload).toBeUndefined();
    expect(runner.calls.some((call) => call.args[0] === "respawn")).toBe(false);

    const { deps: freshDeps, runner: freshRunner, machine: freshMachine } = buildMachine();
    freshMachine.claudeListing = null;
    const blind = runWatchTick(freshDeps);
    expect(blind.recoveries).toEqual([]);
    expect(blind.reload).toBeUndefined();
    expect(blind.slots[0].isOwnerSessionActive).toBeUndefined();
    expect(freshRunner.calls.some((call) => call.args[0] === "--resume")).toBe(false);
  });

  it("restarts an idle owner's dead loop without stopping, resuming or prompting the owner", () => {
    const { deps, runner, paths, launches } = buildMachine();
    writeSlot(paths.slotsDir, "idle-dead", {
      prsJson: [openPrEntry("o/r", 2)],
      ownerSessionId: "idle-bg",
      heartbeatMtimeMs: NOW_MS - 2 * HOUR_MS,
      isRegistered: true,
    });
    appendInstall(paths.muggleInstallLogFile, NOW_MS - 60_000, "2.0.0");
    const snapshot = runWatchTick(deps);

    expect(launches.map(([slug]) => slug)).toContain("idle-dead");
    expect(snapshot.recoveries).toEqual([]);
    expect(sessionCalls(runner).filter((args) => args.includes("idle-bg") || args.includes("idle-bg1"))).toEqual([]);
    expect(snapshot.reload?.decisions.find((decision) => decision.sessionId === "idle-bg")?.action).toBe(ReloadAction.Skip);
  });

  it("stops an idle owner and resumes it on its own PR's report, leaving it out of the same tick's reload", () => {
    const { deps, runner, paths, projectCwd } = buildMachine();
    writeFileSync(join(paths.claudeProjectsDir, "repo", "idle-bg.jsonl"), `${JSON.stringify({ cwd: projectCwd })}\n`);
    const slotDir = writeSlot(paths.slotsDir, "idle-dead", {
      prsJson: [openPrEntry("o/r", 2)],
      ownerSessionId: "idle-bg",
      heartbeatMtimeMs: NOW_MS - 2 * HOUR_MS,
      isRegistered: true,
    });
    writeFileSync(join(slotDir, SERVICE_LOOP_OUTPUT_FILE), "EVENT pr=2 checks settled red head=head2\n");
    appendInstall(paths.muggleInstallLogFile, NOW_MS - 60_000, "2.0.0");
    const snapshot = runWatchTick(deps);

    expect(snapshot.recoveries.find((recovery) => recovery.ownerSessionId === "idle-bg")).toMatchObject({
      slotSlug: "idle-dead",
      outcome: WatcherRecoveryOutcome.Resumed,
      ownerShortId: "idle-bg1",
    });
    expect(sessionCalls(runner).filter((args) => args.includes("idle-bg") || args.includes("idle-bg1"))).toEqual([
      ["stop", "idle-bg1"],
      ["--resume", "idle-bg", "--bg", "/muggle:muggle-pr-followup idle-dead 2 --wake=event"],
    ]);
    expect(snapshot.reload?.decisions.map((decision) => decision.sessionId)).not.toContain("idle-bg");
  });

  it("gives up on an owner that outlives its stop instead of starting a copy of it", () => {
    const { deps, runner, paths, machine, projectCwd } = buildMachine();
    writeFileSync(join(paths.claudeProjectsDir, "repo", "idle-bg.jsonl"), `${JSON.stringify({ cwd: projectCwd })}\n`);
    const slotDir = writeSlot(paths.slotsDir, "idle-dead", { prsJson: [openPrEntry("o/r", 2)], ownerSessionId: "idle-bg", heartbeatMtimeMs: NOW_MS - 2 * HOUR_MS, isRegistered: true });
    writeFileSync(join(slotDir, SERVICE_LOOP_OUTPUT_FILE), "EVENT pr=2 checks settled red head=head2\n");
    machine.unstoppableShortIds.add("idle-bg1");
    const naps: number[] = [];
    const snapshot = runWatchTick({ ...deps, sleep: (durationMs) => naps.push(durationMs) });

    expect(snapshot.recoveries.find((recovery) => recovery.ownerSessionId === "idle-bg")?.outcome).toBe(WatcherRecoveryOutcome.ResumeFailed);
    expect(runner.calls.some((call) => call.args[0] === "--resume" && call.args[1] === "idle-bg")).toBe(false);
    expect(naps.reduce((total, durationMs) => total + durationMs, 0)).toBe(SESSION_EXIT_WAIT_MS);
  });

  it("resumes an owner that is still listed but has no process behind it, without a stop", () => {
    const { deps, runner, machine, paths } = buildMachine();
    machine.claudeListing = [...(machine.claudeListing ?? []), { id: "owner-go", sessionId: "owner-gone", kind: "background", state: "blocked" }];
    writeFileSync(join(paths.slotsDir, "red-pr", SERVICE_LOOP_OUTPUT_FILE), `${NEW_REVIEW_LINE}\n`);
    const snapshot = runWatchTick(deps);

    expect(snapshot.slots.find((slot) => slot.slug === "red-pr")?.isOwnerSessionActive).toBe(false);
    expect(snapshot.recoveries.map((recovery) => [recovery.ownerSessionId, recovery.outcome, recovery.ownerShortId])).toEqual([
      ["owner-gone", WatcherRecoveryOutcome.Resumed, undefined],
    ]);
    expect(runner.calls.some((call) => call.args[0] === "stop")).toBe(false);
  });

  it("leaves a watch owner running through a reload even when its PR's status could not be fetched", () => {
    const { deps, runner, paths } = buildMachine();
    writeSlot(paths.slotsDir, "idle-owned", { prsJson: [openPrEntry("o/r", 3)], ownerSessionId: "idle-bg", heartbeatMtimeMs: NOW_MS - 30_000 });
    appendInstall(paths.muggleInstallLogFile, NOW_MS - 60_000, "2.0.0");
    const snapshot = runWatchTick(deps);

    expect(snapshot.slots.find((slot) => slot.slug === "idle-owned")?.live).toBeUndefined();
    expect(snapshot.reload?.decisions.find((decision) => decision.sessionId === "idle-bg")?.action).toBe(ReloadAction.Skip);
    expect(sessionCalls(runner)).toEqual([]);
  });

  it("reports without restarting loops or waking anyone when recovery is off", () => {
    const { deps, runner, launches } = buildMachine();
    const snapshot = runWatchTick({ ...deps, isRecoveryEnabled: false });
    expect(snapshot.recoveries).toEqual([]);
    expect(snapshot.serviceArms).toEqual([]);
    expect(launches).toEqual([]);
    expect(runner.calls.some((call) => call.args[0] === "--resume")).toBe(false);
  });

  it("holds owner wakes while Claude's cached usage shows a limit that has not reset", () => {
    const { deps, runner, paths } = buildMachine();
    writeFileSync(join(paths.slotsDir, "red-pr", SERVICE_LOOP_OUTPUT_FILE), `${NEW_REVIEW_LINE}\n`);
    const resetsAt = new Date(NOW_MS + HOUR_MS).toISOString();
    writeFileSync(
      paths.claudeGlobalConfigFile,
      JSON.stringify({ cachedUsageUtilization: { utilization: { seven_day: { utilization: 100, resets_at: resetsAt, locked_reason: null } } } }),
    );
    const snapshot = runWatchTick(deps);

    expect(snapshot.recoveries.length).toBeGreaterThan(0);
    expect(snapshot.recoveries.every((recovery) => recovery.outcome === WatcherRecoveryOutcome.AwaitingUsageLimitReset)).toBe(true);
    expect(runner.calls.some((call) => call.args[0] === "--resume" || call.args[0] === "stop")).toBe(false);
  });

  it("tells the PR once that its owner sits at a usage limit, naming when it lifts", () => {
    const { deps, runner, paths } = buildMachine();
    const slotDir = join(paths.slotsDir, "red-pr");
    writeFileSync(join(slotDir, SERVICE_LOOP_OUTPUT_FILE), `${NEW_REVIEW_LINE}\n`);
    writeFileSync(join(slotDir, "last_seen.json"), JSON.stringify({ "o/r#1": { lastBodyReviewId: 41 } }));
    const resetsAt = new Date(NOW_MS + HOUR_MS).toISOString();
    writeFileSync(
      paths.claudeGlobalConfigFile,
      JSON.stringify({ cachedUsageUtilization: { utilization: { seven_day: { utilization: 100, resets_at: resetsAt, locked_reason: null } } } }),
    );
    runWatchTick(deps);
    runWatchTick({ ...deps, nowMs: NOW_MS + 120_000 });

    const posts = runner.calls.filter((call) => call.executable === "gh" && call.args.includes("--method"));
    expect(posts).toHaveLength(1);
    expect(posts[0].args).toContain("repos/o/r/issues/1/comments");
    expect(posts[0].args.find((arg) => arg.startsWith("body="))).toContain(`(usage-limited until ${resetsAt.replace(/\.\d{3}Z$/, "Z")})`);
    expect(JSON.parse(readFileSync(join(slotDir, "last_seen.json"), "utf-8"))).toEqual({
      "o/r#1": { lastBodyReviewId: 41, owner_offline_notice_comment_id: POSTED_COMMENT_ID },
    });
    expect(readEvents(paths.watchDir).filter((event) => event.kind === WatchEventKind.OwnerOfflineNoticed)).toHaveLength(1);
  });

  it("tells the PR its ended owner cannot be woken, and forgets the notice once a wake lands", () => {
    const { deps, runner, paths } = buildMachine();
    const slotDir = join(paths.slotsDir, "red-pr");
    const transcriptPath = join(paths.claudeProjectsDir, "repo", "owner-gone.jsonl");
    const transcript = readFileSync(transcriptPath, "utf-8");
    rmSync(transcriptPath);
    writeFileSync(join(slotDir, SERVICE_LOOP_OUTPUT_FILE), `${NEW_REVIEW_LINE}\n`);
    const first = runWatchTick(deps);

    expect(first.recoveries.map((recovery) => recovery.outcome)).toEqual([WatcherRecoveryOutcome.TranscriptMissing]);
    const posts = runner.calls.filter((call) => call.executable === "gh" && call.args.includes("--method"));
    expect(posts.map((call) => call.args.find((arg) => arg.startsWith("body=")))).toEqual([
      expect.stringContaining("is offline (ended). Open decisions above still apply; to take over, run `/muggle-pr-followup adopt red-pr` in a new session."),
    ]);
    expect(JSON.parse(readFileSync(join(slotDir, "last_seen.json"), "utf-8"))["o/r#1"].owner_offline_notice_comment_id).toBe(POSTED_COMMENT_ID);

    writeFileSync(transcriptPath, transcript);
    const second = runWatchTick({ ...deps, nowMs: NOW_MS + 120_000 });
    expect(second.recoveries.map((recovery) => recovery.outcome)).toEqual([WatcherRecoveryOutcome.Resumed]);
    expect(JSON.parse(readFileSync(join(slotDir, "last_seen.json"), "utf-8"))["o/r#1"].owner_offline_notice_comment_id).toBeNull();
  });

  it("judges by heartbeat alone when the process table cannot be read", () => {
    const { deps } = buildMachine();
    const snapshot = runWatchTick({ ...deps, runCommand: (executable, args, options) => (executable === "ps" ? null : deps.runCommand(executable, args, options)) });
    expect(snapshot.processes).toEqual([]);
    expect(snapshot.sessions.every((session) => session.loadedAtMs === undefined)).toBe(true);
    expect(snapshot.slots.map((slot) => slot.watcher)).toEqual(["dead", "polling"]);
  });
});

describe("runWatchTick Remote Control", () => {
  it("restarts sessions off Remote Control in place once their turn is over, watch owners included", () => {
    const { deps, runner, paths, launches } = buildMachine();
    logInWithRemoteControl(paths, "account-a");
    writeRegistry(paths.claudeSessionRegistryDir, 70, "owner-live", { status: "shell" });
    writeRegistry(paths.claudeSessionRegistryDir, 71, "idle-bg", { status: "idle", bridgeSessionId: null });
    const snapshot = runWatchTick(deps);

    expect(snapshot.remoteControl?.respawnedSessionIds).toEqual(["owner-live", "idle-bg"]);
    expect(respawnCallsOrResumes(runner)).toEqual([["respawn", "owner-li"], ["respawn", "idle-bg1"]]);
    expect(snapshot.remoteControl?.decisions.find((decision) => decision.sessionId === "terminal-1")?.action).toBe(ReloadAction.NotifyManual);
    expect(launches.map(([slug]) => slug)).not.toContain("watched");
    expect(readEvents(paths.watchDir).filter((event) => event.kind === WatchEventKind.Respawned).map((event) => event.message)).toEqual([
      "restarted to reconnect Remote Control: no Remote Control link",
      "restarted to reconnect Remote Control: no Remote Control link",
    ]);
    const state = readState(paths.watchDir);
    expect(Object.keys(state.remoteControlRestartsBySession)).toEqual(["owner-live", "idle-bg"]);
    expect(state.claudeLogin).toEqual({ accountUuid: "account-a", observedAtMs: NOW_MS });
  });

  it("leaves linked sessions alone until the login changes, then relinks them under the new one", () => {
    const { deps, runner, paths } = buildMachine();
    logInWithRemoteControl(paths, "account-a");
    writeRegistry(paths.claudeSessionRegistryDir, 70, "owner-live", { status: "shell", bridgeSessionId: "session_owner" });
    writeRegistry(paths.claudeSessionRegistryDir, 71, "idle-bg", { status: "idle", bridgeSessionId: "session_idle" });
    const first = runWatchTick(deps);
    expect(first.remoteControl?.connectedSessionIds).toEqual(["owner-live", "idle-bg"]);
    expect(respawnCallsOrResumes(runner)).toEqual([]);

    logInWithRemoteControl(paths, "account-b", NOW_MS + 30_000);
    const second = runWatchTick({ ...deps, nowMs: NOW_MS + 60_000 });
    expect(second.remoteControl?.decisions.filter((decision) => decision.action === ReloadAction.Respawn).map((decision) => decision.reason)).toEqual([
      "linked under an earlier login",
      "linked under an earlier login",
    ]);
    expect(respawnCallsOrResumes(runner)).toEqual([["respawn", "owner-li"], ["respawn", "idle-bg1"]]);
    expect(readState(paths.watchDir).claudeLogin).toEqual({ accountUuid: "account-b", effectiveAtMs: NOW_MS + 30_000, observedAtMs: NOW_MS + 60_000 });
  });

  it("leaves a session the reload just restarted to the reload, and shares its restart cap", () => {
    const { deps, runner, paths } = buildMachine();
    logInWithRemoteControl(paths, "account-a");
    writeRegistry(paths.claudeSessionRegistryDir, 70, "owner-live", { status: "shell" });
    writeRegistry(paths.claudeSessionRegistryDir, 71, "idle-bg", { status: "idle" });
    appendInstall(paths.muggleInstallLogFile, NOW_MS - 60_000, "2.0.0");
    const snapshot = runWatchTick(deps);

    expect(snapshot.reload?.respawnedSessionIds).toEqual(["idle-bg"]);
    expect(snapshot.remoteControl?.respawnedSessionIds).toEqual(["owner-live"]);
    expect(snapshot.remoteControl?.decisions.some((decision) => decision.sessionId === "idle-bg")).toBe(false);
    expect(respawnCallsOrResumes(runner).filter((args) => args[0] === "respawn")).toHaveLength(2);
  });

  it("waits for a turn in flight and leaves a workspace that refuses restarts", () => {
    const { deps, runner, paths, machine, projectCwd } = buildMachine();
    logInWithRemoteControl(paths, "account-a");
    writeRegistry(paths.claudeSessionRegistryDir, 70, "owner-live", { status: "busy" });
    writeRegistry(paths.claudeSessionRegistryDir, 71, "idle-bg", { status: "idle" });
    machine.untrustedCwds.add(projectCwd);
    const snapshot = runWatchTick(deps);

    expect(snapshot.remoteControl?.decisions.find((decision) => decision.sessionId === "owner-live")?.action).toBe(ReloadAction.Defer);
    expect(snapshot.remoteControl?.untrustedSessionIds).toEqual(["idle-bg"]);
    expect(respawnCallsOrResumes(runner)).toEqual([]);
    expect(readEvents(paths.watchDir).some((event) => event.kind === WatchEventKind.RestartRefused)).toBe(true);
  });

  it("takes over a watch loop its restarted owner did not adopt, without touching the session", () => {
    const { deps, runner, paths, machine, launches } = buildMachine();
    (machine.claudeListing as Array<{ id: string; status?: string }>)[0].status = "idle";
    writeRegistry(paths.claudeSessionRegistryDir, 70, "owner-live", { status: "idle", statusUpdatedAt: NOW_MS - 30_000 });
    const snapshot = runWatchTick(deps);

    expect(snapshot.slots.find((slot) => slot.slug === "watched")).toMatchObject({ watcher: "deaf", isLoopDroppedByOwner: true });
    expect(launches).toContainEqual(["watched", "main"]);
    expect(snapshot.findings.find((current) => current.code === WatchFindingCode.WatcherDeaf)?.message).toContain("is running but no longer holds it");
    expect(respawnCallsOrResumes(runner)).toEqual([]);
  });

  it("runs no pass without Remote Control at startup, a claude.ai login, or with the pass switched off", () => {
    const off = buildMachine();
    expect(runWatchTick(off.deps).remoteControl).toBeUndefined();

    const switchedOff = buildMachine();
    logInWithRemoteControl(switchedOff.paths, "account-a");
    expect(runWatchTick({ ...switchedOff.deps, isRemoteControlKeptOn: false }).remoteControl).toBeUndefined();

    const noLogin = buildMachine();
    logInWithRemoteControl(noLogin.paths, "account-a");
    writeFileSync(noLogin.paths.claudeGlobalConfigFile, JSON.stringify({}));
    expect(runWatchTick(noLogin.deps).remoteControl).toBeUndefined();

    for (const machine of [off, switchedOff, noLogin]) expect(respawnCallsOrResumes(machine.runner)).toEqual([]);
  });
});

// A transcript whose startup lists the Muggle MCP server among the session's servers.
function writeMuggleMcpTranscript(paths: WatchPaths, projectCwd: string, sessionId: string): void {
  const startup = { type: "attachment", attachment: { type: "deferred_tools_delta", pendingMcpServers: [{ name: "plugin:muggle:muggle" }] } };
  writeFileSync(join(paths.claudeProjectsDir, "repo", `${sessionId}.jsonl`), `${JSON.stringify({ cwd: projectCwd })}\n${JSON.stringify(startup)}\n`);
}

describe("runWatchTick Muggle MCP recovery", () => {
  const TICK_INTERVAL_MS = 2 * 60_000;

  it("restarts an idle background session whose Muggle MCP server is gone, on the tick that confirms it", () => {
    const { deps, runner, paths, machine, projectCwd } = buildMachine();
    for (const sessionId of ["owner-live", "idle-bg", "terminal-1"]) writeMuggleMcpTranscript(paths, projectCwd, sessionId);
    writeRegistry(paths.claudeSessionRegistryDir, 71, "idle-bg", { status: "idle" });
    machine.psOutput += "\n  61    70   01:00:00 2048 /usr/bin/node /g/@muggleai/works/bin/muggle.js serve";

    const first = runWatchTick(deps);
    expect(first.mcpRecover?.connectedSessionIds).toEqual(["owner-live"]);
    expect(first.mcpRecover?.decisions.find((decision) => decision.sessionId === "idle-bg")).toMatchObject({
      action: ReloadAction.Defer,
      reason: "no Muggle MCP server — confirming on the next tick",
    });
    expect(respawnCallsOrResumes(runner)).toEqual([]);

    const second = runWatchTick({ ...deps, nowMs: NOW_MS + TICK_INTERVAL_MS });
    expect(second.mcpRecover?.respawnedSessionIds).toEqual(["idle-bg"]);
    expect(respawnCallsOrResumes(runner)).toEqual([["respawn", "idle-bg1"]]);
    expect(second.mcpRecover?.decisions.find((decision) => decision.sessionId === "terminal-1")).toMatchObject({
      action: ReloadAction.NotifyManual,
      reason: "no Muggle MCP server — terminal session, run /mcp in it",
    });
    expect(readEvents(paths.watchDir).filter((event) => event.kind === WatchEventKind.Respawned).map((event) => event.message)).toEqual([
      "restarted to reconnect the Muggle MCP server: no Muggle MCP server",
    ]);
    expect(Object.keys(readState(paths.watchDir).mcpRecoverRestartsBySession)).toEqual(["idle-bg"]);
  });

  it("never restarts a session whose transcript does not name the Muggle MCP server, and runs no pass when switched off", () => {
    const unconfigured = buildMachine();
    writeRegistry(unconfigured.paths.claudeSessionRegistryDir, 71, "idle-bg", { status: "idle" });
    runWatchTick(unconfigured.deps);
    const unconfiguredSecond = runWatchTick({ ...unconfigured.deps, nowMs: NOW_MS + TICK_INTERVAL_MS });
    expect(unconfiguredSecond.mcpRecover?.decisions).toEqual([]);

    const switchedOff = buildMachine();
    writeMuggleMcpTranscript(switchedOff.paths, switchedOff.projectCwd, "idle-bg");
    writeRegistry(switchedOff.paths.claudeSessionRegistryDir, 71, "idle-bg", { status: "idle" });
    runWatchTick({ ...switchedOff.deps, isMcpRecoverEnabled: false });
    const switchedOffSecond = runWatchTick({ ...switchedOff.deps, isMcpRecoverEnabled: false, nowMs: NOW_MS + TICK_INTERVAL_MS });
    expect(switchedOffSecond.mcpRecover).toBeUndefined();

    for (const machine of [unconfigured, switchedOff]) expect(respawnCallsOrResumes(machine.runner)).toEqual([]);
  });

  it("leaves a session another pass restarted this tick to that pass, and shares the restart cap", () => {
    const { deps, runner, paths, projectCwd } = buildMachine();
    writeMuggleMcpTranscript(paths, projectCwd, "idle-bg");
    writeRegistry(paths.claudeSessionRegistryDir, 71, "idle-bg", { status: "idle" });
    runWatchTick(deps);
    appendInstall(paths.muggleInstallLogFile, NOW_MS + 60_000, "2.0.0");
    const second = runWatchTick({ ...deps, nowMs: NOW_MS + TICK_INTERVAL_MS });

    expect(second.reload?.respawnedSessionIds).toEqual(["idle-bg"]);
    expect(second.mcpRecover?.decisions.some((decision) => decision.sessionId === "idle-bg")).toBe(false);
    expect(respawnCallsOrResumes(runner)).toEqual([["respawn", "idle-bg1"]]);
  });
});

describe("runReloadPluginsPass", () => {
  it("previews without restarting or writing state", () => {
    const { deps, runner, paths } = buildMachine();
    const preview = runReloadPluginsPass(deps, true);
    expect(preview?.decisions.find((decision) => decision.sessionId === "idle-bg")?.action).toBe(ReloadAction.Respawn);
    expect(runner.calls.some((call) => call.args[0] === "respawn" || call.args[0] === "--bg")).toBe(false);
    expect(existsSync(join(paths.watchDir, "state.json"))).toBe(false);
  });

  it("restarts every idle session loaded before now and leaves busy ones for later ticks", () => {
    const { deps, runner, paths, notifications } = buildMachine();
    const report = runReloadPluginsPass(deps, false);
    expect(report?.respawnedSessionIds).toEqual(["idle-bg"]);
    expect(runner.calls.filter((call) => call.args[0] === "respawn")).toHaveLength(1);
    expect(notifications).toEqual([["Plugins changed — run /reload-plugins in: my terminal"]]);
    expect(readState(paths.watchDir).pendingReload.changedAtMs).toBe(NOW_MS);
    expect(readEvents(paths.watchDir)[0].kind).toBe(WatchEventKind.ReloadRequested);
  });

  it("leaves the last snapshot's watch owners running", () => {
    const { deps, runner, paths } = buildMachine();
    writeSlot(paths.slotsDir, "idle-owned", { prsJson: [openPrEntry("o/r", 2)], ownerSessionId: "idle-bg", heartbeatMtimeMs: NOW_MS - 30_000 });
    runWatchTick({ ...deps, isAutoReloadEnabled: false });
    const report = runReloadPluginsPass({ ...deps, nowMs: NOW_MS + 60_000 }, false);
    expect(report?.decisions.find((decision) => decision.sessionId === "idle-bg")?.action).toBe(ReloadAction.Skip);
    expect(sessionCalls(runner)).toEqual([]);
  });

  it("returns null when Claude's sessions cannot be listed", () => {
    const { deps, machine } = buildMachine();
    machine.claudeListing = null;
    expect(runReloadPluginsPass(deps, false)).toBeNull();
  });

  it("continues an install's sweep, so refused workspaces stop filling the restart cap", () => {
    const { deps, runner, paths, machine, projectCwd } = buildMachine();
    appendInstall(paths.muggleInstallLogFile, NOW_MS - 60_000, "2.0.0");
    machine.untrustedCwds.add(projectCwd);
    addIdleSessions(paths, machine, projectCwd, ["refused-1", "refused-2"]);
    addIdleSessions(paths, machine, `${projectCwd}-trusted`, ["reachable"]);

    expect(runReloadPluginsPass(deps, false)?.untrustedSessionIds).toEqual(["idle-bg", "refused-1", "refused-2"]);
    const preview = runReloadPluginsPass({ ...deps, nowMs: NOW_MS + 30_000 }, true);
    expect(preview?.decisions.find((decision) => decision.sessionId === "reachable")?.action).toBe(ReloadAction.Respawn);

    expect(runReloadPluginsPass({ ...deps, nowMs: NOW_MS + 60_000 }, false)?.respawnedSessionIds).toEqual(["reachable"]);
    expect(runner.calls.filter((call) => call.args[0] === "--bg" && call.options?.cwd === projectCwd)).toHaveLength(1);
    expect(readState(paths.watchDir).pendingReload.changedAtMs).toBe(NOW_MS - 60_000);
  });

  it("reaches the next sessions on a repeat run instead of restarting the first ones again", () => {
    const { deps, runner, paths, machine, projectCwd } = buildMachine();
    addIdleSessions(paths, machine, projectCwd, ["idle-2", "idle-3", "idle-4"]);

    runReloadPluginsPass(deps, false);
    runReloadPluginsPass({ ...deps, nowMs: NOW_MS + 60_000 }, false);

    expect(respawnedShortIds(runner)).toEqual(["idle-bg1", "idle-2", "idle-3", "idle-4"]);
    expect(readState(paths.watchDir).pendingReload.changedAtMs).toBe(NOW_MS);
  });

  it("opens a new sweep once the last one owes nothing", () => {
    const { deps, runner, paths } = buildMachine();
    runReloadPluginsPass(deps, false);
    runReloadPluginsPass({ ...deps, nowMs: NOW_MS + 60_000 }, false);

    expect(respawnedShortIds(runner)).toEqual(["idle-bg1", "idle-bg1"]);
    expect(readState(paths.watchDir).pendingReload.changedAtMs).toBe(NOW_MS + 60_000);
  });

  it("leaves what the cap held back to the next tick, which keeps the manual record", () => {
    const { deps, runner, paths, machine, projectCwd } = buildMachine();
    addIdleSessions(paths, machine, projectCwd, ["idle-2", "idle-3", "idle-4"]);

    runReloadPluginsPass(deps, false);
    runWatchTick({ ...deps, nowMs: NOW_MS + 120_000 });

    expect(respawnedShortIds(runner)).toEqual(["idle-bg1", "idle-2", "idle-3", "idle-4"]);
    expect(readState(paths.watchDir).pendingReload.changedAtMs).toBe(NOW_MS);
  });

  it("gives way to an install newer than the manual sweep", () => {
    const { deps, paths } = buildMachine();
    runReloadPluginsPass(deps, false);
    appendInstall(paths.muggleInstallLogFile, NOW_MS + 60_000, "2.0.0");
    runWatchTick({ ...deps, nowMs: NOW_MS + 120_000 });

    expect(readState(paths.watchDir).pendingReload.changedAtMs).toBe(NOW_MS + 60_000);
  });
});

describe("slot registration through the service", () => {
  it("registers and unregisters a slot by its dir", () => {
    const slotDir = writeSlot(join(makeTempDir("slots"), "sessions"), "csv", { prsJson: [openPrEntry("o/r", 1)] });
    registerWatchSlot(slotDir, new Date(NOW_MS));
    expect(JSON.parse(readFileSync(join(slotDir, "watch-registration.json"), "utf-8")).registered_by).toBe("muggle-watch-cli");
    expect(unregisterWatchSlot(slotDir)).toBe(true);
    expect(unregisterWatchSlot(slotDir)).toBe(false);
  });
});

// A transcript whose last turn is the notice Claude writes when a usage limit ends it, then the rows it writes after.
function writeLimitStoppedTranscript(paths: WatchPaths, sessionId: string, cwd: string, resetsAtMs: number): void {
  const notice = {
    type: "assistant",
    uuid: `notice-${sessionId}`,
    timestamp: new Date(NOW_MS - 2 * HOUR_MS).toISOString(),
    isSidechain: false,
    message: { model: "<synthetic>", content: [{ type: "text", text: "You've hit your session limit · resets 11am" }] },
    apiError: "usage_limit_reached",
    apiErrorParams: { rate_limit_info: { resetsAt: resetsAtMs / 1000, rateLimitType: "five_hour" } },
  };
  const lines = [{ cwd: cwd, type: "user", message: { content: "build it" } }, notice, { type: "system" }, { type: "last-prompt" }, { type: "cost-state" }];
  writeFileSync(join(paths.claudeProjectsDir, "repo", `${sessionId}.jsonl`), `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`);
}

function writeUsageCache(paths: WatchPaths, fiveHourUtilization: number, resetsAtMs: number): void {
  const fiveHour = { utilization: fiveHourUtilization, resets_at: new Date(resetsAtMs).toISOString() };
  writeFileSync(paths.claudeGlobalConfigFile, JSON.stringify({ cachedUsageUtilization: { utilization: { five_hour: fiveHour } } }));
}

describe("runWatchTick usage-limit continues", () => {
  it("continues a background session a usage limit stopped, in place and once, after the limit resets", () => {
    const { deps, runner, paths, projectCwd } = buildMachine();
    writeLimitStoppedTranscript(paths, "idle-bg", projectCwd, NOW_MS - HOUR_MS);
    writeUsageCache(paths, 12, NOW_MS + 4 * HOUR_MS);
    const snapshot = runWatchTick({ ...deps, isLimitResumeEnabled: true });

    expect(respawnCallsOrResumes(runner)).toEqual([
      ["stop", "idle-bg1"],
      ["--resume", "idle-bg", "--bg", LIMIT_RESUME_PROMPT],
    ]);
    expect(snapshot.limitResumes?.decisions).toEqual([
      expect.objectContaining({ sessionId: "idle-bg", action: LimitResumeAction.Continue, outcome: WatcherRecoveryOutcome.Resumed }),
    ]);
    expect(readEvents(paths.watchDir).find((event) => event.kind === WatchEventKind.Resumed)?.message).toMatch(/^continued it after its usage limit reset/);
    expect(readState(paths.watchDir).limitResumeAttemptsBySession).toEqual({
      "idle-bg": [{ noticeUuid: "notice-idle-bg", at: new Date(NOW_MS).toISOString(), isContinued: true }],
    });

    const again = runWatchTick({ ...deps, nowMs: NOW_MS + 60_000, isLimitResumeEnabled: true });
    expect(again.limitResumes?.decisions).toEqual([]);
    expect(respawnCallsOrResumes(runner)).toHaveLength(2);
  });

  it("waits while the notice's own limit or the account's usage window has not reset", () => {
    const notReset = buildMachine();
    writeLimitStoppedTranscript(notReset.paths, "idle-bg", notReset.projectCwd, NOW_MS + HOUR_MS);
    const waiting = runWatchTick({ ...notReset.deps, isLimitResumeEnabled: true });
    expect(waiting.limitResumes?.decisions[0]).toMatchObject({ action: LimitResumeAction.Wait, reason: `limit resets at ${new Date(NOW_MS + HOUR_MS).toISOString()}` });

    const accountLimited = buildMachine();
    writeLimitStoppedTranscript(accountLimited.paths, "idle-bg", accountLimited.projectCwd, NOW_MS - HOUR_MS);
    writeUsageCache(accountLimited.paths, 100, NOW_MS + HOUR_MS);
    const held = runWatchTick({ ...accountLimited.deps, isLimitResumeEnabled: true });
    expect(held.limitResumes?.decisions[0]).toMatchObject({ action: LimitResumeAction.Wait, reason: "the account is still at a usage limit" });

    for (const machine of [notReset, accountLimited]) expect(respawnCallsOrResumes(machine.runner)).toEqual([]);
  });

  it("waits while the status line's usage shows the signed-in account at its limit", () => {
    const { deps, runner, paths, projectCwd } = buildMachine();
    writeLimitStoppedTranscript(paths, "idle-bg", projectCwd, NOW_MS - HOUR_MS);
    writeFileSync(paths.claudeGlobalConfigFile, JSON.stringify({ oauthAccount: { accountUuid: "a1" } }));
    mkdirSync(paths.watchDir, { recursive: true });
    writeFileSync(join(paths.watchDir, CLAUDE_USAGE_FILE), JSON.stringify({ rate_limits: { seven_day: { used_percentage: 100, resets_at: (NOW_MS + HOUR_MS) / 1000 } } }));
    const held = runWatchTick({ ...deps, isLimitResumeEnabled: true });
    expect(held.limitResumes?.decisions[0]).toMatchObject({ action: LimitResumeAction.Wait, reason: "the account is still at a usage limit" });
    expect(respawnCallsOrResumes(runner)).toEqual([]);
    expect(readRegister(paths.watchDir).accountUsage).toMatchObject([{ accountId: "a1", windows: [{ usedPercent: 100 }] }]);
  });

  it("leaves terminal sessions and turns in flight alone, and does nothing with the pass switched off", () => {
    const { deps, runner, paths, projectCwd } = buildMachine();
    writeLimitStoppedTranscript(paths, "owner-live", projectCwd, NOW_MS - HOUR_MS);
    writeLimitStoppedTranscript(paths, "terminal-1", projectCwd, NOW_MS - HOUR_MS);
    const snapshot = runWatchTick({ ...deps, isLimitResumeEnabled: true });
    expect(snapshot.limitResumes?.decisions.map((decision) => [decision.sessionId, decision.action, decision.reason])).toEqual([
      ["owner-live", LimitResumeAction.Skip, "turn in flight (busy)"],
      ["terminal-1", LimitResumeAction.Skip, "terminal session, continue it there"],
    ]);
    expect(respawnCallsOrResumes(runner)).toEqual([]);

    const switchedOff = buildMachine();
    writeLimitStoppedTranscript(switchedOff.paths, "idle-bg", switchedOff.projectCwd, NOW_MS - HOUR_MS);
    expect(runWatchTick({ ...switchedOff.deps, isLimitResumeEnabled: false }).limitResumes).toBeUndefined();
    expect(respawnCallsOrResumes(switchedOff.runner)).toEqual([]);
  });
});

describe("createDefaultWatchTickDeps", () => {
  it("wires the real edges with the requested switches", () => {
    const deps = createDefaultWatchTickDeps({
      isAutoReloadEnabled: false,
      isRecoveryEnabled: true,
      isRemoteControlKeptOn: false,
      isLimitResumeEnabled: true,
      isMcpRecoverEnabled: false,
    });
    expect(deps.platform).toBe(process.platform);
    expect(deps.isAutoReloadEnabled).toBe(false);
    expect(deps.isRecoveryEnabled).toBe(true);
    expect(deps.isRemoteControlKeptOn).toBe(false);
    expect(deps.isLimitResumeEnabled).toBe(true);
    expect(deps.isMcpRecoverEnabled).toBe(false);
    expect(deps.paths.watchDir).toMatch(/[\\/]\.muggle-ai[\\/]watch$/);
    expect(deps.paths.muggleInstallLogFile).toMatch(/[\\/]\.muggle-ai[\\/]postinstall\.log$/);
  });
});

describe("runWatchTick watch QoS", () => {
  beforeEach(() => {
    vi.stubEnv(WATCH_QOS_LEDGER_ENV_VAR, "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const signalsIn = (paths: WatchPaths): WatchQosSignal[] =>
    readWatchQosRecords(resolveWatchQosPaths(paths.watchQosDir)).map((record) => record.signal);

  it("records the dead watcher and the red head it sees into the tick's ledger", () => {
    const { deps, paths } = buildMachine();
    runWatchTick(deps);
    expect(signalsIn(paths).sort()).toEqual([WatchQosSignal.CiRedObserved, WatchQosSignal.WatcherDown].sort());
  });

  it("records merged-red for a PR that merged on an unhandled red head, before closing its slot out", () => {
    const { deps, machine, paths } = buildMachine();
    runWatchTick(deps);
    machine.prNodesByNumber[1] = {
      state: "MERGED",
      headRefOid: "head1",
      baseRefName: "main",
      commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] },
    };
    exitServiceLoop(machine, join(paths.slotsDir, "red-pr"), "TERMINAL pr=1 state=MERGED");
    expect(runWatchTick({ ...deps, nowMs: NOW_MS + 120_000 }).closedOutSlugs).toEqual(["red-pr"]);
    expect(signalsIn(paths)).toContain(WatchQosSignal.MergedRed);
  });
});
