import { homedir } from "os";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { ProviderPrState } from "../../guardrails/types.js";
import { defaultCommandRunner } from "../../watch/command-runner.js";
import { formatDuration, shortSessionId, shortSha } from "../../watch/format.js";
import { composeTickNotification, createDesktopNotifier } from "../../watch/notify.js";
import { resolveWatchPaths } from "../../watch/paths.js";
import { renderWatchStatus } from "../../watch/render.js";
import {
  ClaudeJobState,
  ClaudeSessionKind,
  ClaudeTurnStatus,
  CiRollupState,
  PrMergeStateStatus,
  LimitResumeAction,
  ReloadAction,
  TrackedProcessKind,
  WatcherLiveness,
  ServiceArmOutcome,
  ServiceLoopReportKind,
  WatcherRecoveryOutcome,
  WatchFindingCode,
  WatchFindingSeverity,
  WorkSessionAgent,
  type WatchFinding,
  type WatchSnapshot,
} from "../../watch/types.js";
import { scriptedRunner, succeeded } from "./fixtures.js";

function alert(subject: string, severity = WatchFindingSeverity.Alert): WatchFinding {
  return { key: subject, code: WatchFindingCode.CiFailing, severity: severity, subject: subject, message: "checks are failure" };
}

describe("composeTickNotification", () => {
  it("lists new alerts, attempted wakes, and sessions that must reload by hand", () => {
    const lines = composeTickNotification(
      [alert("o/r#1"), alert("o/r#2", WatchFindingSeverity.Warning)],
      [
        { ownerSessionId: "aaaaaaaa-1", slotSlug: "csv", slotDir: "/s/csv", prNumber: 7, reportKind: ServiceLoopReportKind.Event, outcome: WatcherRecoveryOutcome.Resumed },
        { ownerSessionId: "bbbbbbbb-1", slotSlug: "x", slotDir: "/s/x", prNumber: 8, reportKind: ServiceLoopReportKind.Event, outcome: WatcherRecoveryOutcome.ResumeFailed },
        { ownerSessionId: "cccccccc-1", slotSlug: "z", slotDir: "/s/z", prNumber: 9, reportKind: ServiceLoopReportKind.Event, outcome: WatcherRecoveryOutcome.CoolingDown },
      ],
      undefined,
    );
    expect(lines).toEqual([
      "o/r#1: checks are failure",
      "Woke session aaaaaaaa for PR #7 (event)",
      "Could not wake session bbbbbbbb for PR #8 (event)",
    ]);
    const reload = {
      decisions: [
        { sessionId: "dddddddd-1", name: "fix login", action: ReloadAction.NotifyManual, reason: "" },
        { sessionId: "eeeeeeee-1", action: ReloadAction.NotifyManual, reason: "" },
        { sessionId: "f", action: ReloadAction.Respawn, reason: "" },
        { sessionId: "gggggggg-1", name: "locked", action: ReloadAction.Respawn, reason: "" },
      ],
      respawnedSessionIds: [],
      failedSessionIds: [],
      untrustedSessionIds: ["gggggggg-1"],
    };
    expect(composeTickNotification([], [], reload)).toEqual([
      "Plugins changed — run /reload-plugins in: fix login, eeeeeeee",
      "Can't restart locked (workspace not trusted) — run /reload-plugins in them",
    ]);
  });

  it("collapses everything past the line cap into a count", () => {
    const lines = composeTickNotification([alert("a"), alert("b"), alert("c"), alert("d"), alert("e")], [], undefined);
    expect(lines).toHaveLength(4);
    expect(lines[3]).toBe("+2 more — muggle watch status");
    expect(composeTickNotification([], [], undefined)).toEqual([]);
  });
});

describe("createDesktopNotifier", () => {
  it("raises a Windows toast through an encoded script that cannot be broken by its text", () => {
    const runner = scriptedRunner(() => succeeded(""));
    createDesktopNotifier("win32", runner.runCommand)("Muggle Watch", ["it's red", "second"]);
    expect(runner.calls[0].executable).toBe("powershell.exe");
    const script = Buffer.from(runner.calls[0].args[runner.calls[0].args.length - 1], "base64").toString("utf16le");
    expect(script).toContain("ToastNotificationManager");
    expect(script).toContain("'it''s red\nsecond'");
  });

  it("uses Notification Center on macOS and notify-send elsewhere, and nothing for no lines", () => {
    const runner = scriptedRunner(() => succeeded(""));
    createDesktopNotifier("darwin", runner.runCommand)('Say "hi"', ["a\\b"]);
    createDesktopNotifier("linux", runner.runCommand)("T", ["body"]);
    createDesktopNotifier("linux", runner.runCommand)("T", []);
    expect(runner.calls).toEqual([
      { executable: "osascript", args: ["-e", 'display notification "a\\\\b" with title "Say \\"hi\\""'], options: undefined },
      { executable: "notify-send", args: ["T", "body"], options: undefined },
    ]);
  });
});

describe("format helpers", () => {
  it("formats durations to their two largest units", () => {
    expect(formatDuration(-5)).toBe("0m");
    expect(formatDuration(47 * 60_000)).toBe("47m");
    expect(formatDuration(125 * 60_000)).toBe("2h05m");
    expect(formatDuration((3 * 24 + 4) * 3_600_000)).toBe("3d04h");
  });

  it("shortens ids and shas", () => {
    expect(shortSessionId("1c714e7e-58b2")).toBe("1c714e7e");
    expect(shortSha("abcdef0123")).toBe("abcdef01");
    expect(shortSha(undefined)).toBe("?");
  });
});

describe("resolveWatchPaths", () => {
  it("follows the agents' home overrides", () => {
    const paths = resolveWatchPaths({ CLAUDE_CONFIG_DIR: "/c", CODEX_HOME: "/x" });
    expect(paths.claudeSessionRegistryDir).toBe(join("/c", "sessions"));
    expect(paths.claudeProjectsDir).toBe(join("/c", "projects"));
    expect(paths.claudeInstalledPluginsFile).toBe(join("/c", "plugins", "installed_plugins.json"));
    expect(paths.claudeGlobalConfigFile).toBe(join("/c", ".claude.json"));
    expect(paths.claudeSettingsFile).toBe(join("/c", "settings.json"));
    expect(paths.claudeCredentialsFile).toBe(join("/c", ".credentials.json"));
    expect(paths.codexSessionsDir).toBe(join("/x", "sessions"));
  });

  it("defaults to the home dir layouts", () => {
    const paths = resolveWatchPaths({});
    expect(paths.watchDir).toBe(join(homedir(), ".muggle-ai", "watch"));
    expect(paths.slotsDir).toBe(join(homedir(), ".muggle-ai", "muggle-do", "sessions"));
    expect(paths.claudeSessionRegistryDir).toBe(join(homedir(), ".claude", "sessions"));
    expect(paths.claudeGlobalConfigFile).toBe(join(homedir(), ".claude.json"));
    expect(paths.codexSessionsDir).toBe(join(homedir(), ".codex", "sessions"));
    expect(paths.muggleInstallLogFile).toBe(join(homedir(), ".muggle-ai", "postinstall.log"));
  });
});

describe("defaultCommandRunner", () => {
  it("keeps stdout and the exit code of a failing command", () => {
    const outcome = defaultCommandRunner(process.execPath, ["-e", "process.stdout.write('partial'); process.exit(3)"]);
    expect(outcome).toEqual({ exitCode: 3, stdout: "partial" });
  });

  it("appends stderr only when asked to capture it", () => {
    const script = "process.stdout.write('out '); process.stderr.write('why it failed'); process.exit(1)";
    expect(defaultCommandRunner(process.execPath, ["-e", script])?.stdout).toBe("out ");
    expect(defaultCommandRunner(process.execPath, ["-e", script], { isStderrCaptured: true })).toEqual({ exitCode: 1, stdout: "out why it failed" });
    expect(defaultCommandRunner(process.execPath, ["-e", script], { isStderrSeparated: true })).toEqual({
      exitCode: 1,
      stdout: "out ",
      stderr: "why it failed",
    });
  });

  it("runs in the requested cwd and returns null for an executable that does not exist", () => {
    const cwd = homedir();
    expect(defaultCommandRunner(process.execPath, ["-e", "process.stdout.write(process.cwd())"], { cwd: cwd })?.stdout).toBe(cwd);
    expect(defaultCommandRunner("muggle-watch-no-such-binary", [])).toBeNull();
  });
});

describe("renderWatchStatus", () => {
  const takenAt = "2026-10-24T12:00:00.000Z";
  const snapshot: WatchSnapshot = {
    takenAt: takenAt,
    installedVersion: "2.0.0",
    sessions: [
      {
        agent: WorkSessionAgent.Claude,
        sessionId: "1c714e7e-58b2",
        name: "watch service",
        cwd: "C:\\repo",
        kind: ClaudeSessionKind.Background,
        turnStatus: ClaudeTurnStatus.Busy,
        jobState: ClaudeJobState.Working,
        loadedAtMs: 1,
        loadedVersion: "2.0.0",
      },
      { agent: WorkSessionAgent.Claude, sessionId: "old-build-1", kind: ClaudeSessionKind.Interactive, loadedAtMs: 1, loadedVersion: "1.0.0" },
      { agent: WorkSessionAgent.Claude, sessionId: "pre-log-1", kind: ClaudeSessionKind.Interactive, loadedAtMs: 1 },
      { agent: WorkSessionAgent.Codex, sessionId: "codex-session-1" },
    ],
    coverage: [
      { repo: "o/a", watched: 2, deaf: 0, dead: 1 },
      { repo: "o/r", watched: 1, deaf: 1, dead: 0 },
    ],
    closedOutSlugs: ["merged-slot"],
    processes: [
      { pid: 1, parentPid: 0, kind: TrackedProcessKind.ClaudeCli, isOrphaned: false },
      { pid: 2, parentPid: 0, kind: TrackedProcessKind.MuggleMcpServer, isOrphaned: true },
      { pid: 3, parentPid: 0, kind: TrackedProcessKind.PrWatchLoop, watchSlotSlug: "csv" },
    ],
    slots: [
      {
        slug: "csv",
        slotDir: "/s/csv",
        pr: { repo: "o/r", number: 7, url: "u7" },
        isRegistered: true,
        watcher: WatcherLiveness.Dead,
        ownerSessionId: "aaaaaaaa-1",
        isOwnerSessionActive: false,
        live: { url: "u7", state: ProviderPrState.Open, ciRollup: CiRollupState.Failure, mergeStateStatus: PrMergeStateStatus.Behind, unresolvedThreadCount: 0 },
      },
      { slug: "x", slotDir: "/s/x", pr: { repo: "o/r", number: 8, url: "u8" }, isRegistered: false, watcher: WatcherLiveness.Polling, ownerSessionId: "b", isOwnerSessionActive: undefined },
      { slug: "y", slotDir: "/s/y", pr: { repo: "o/r", number: 9, url: "u9" }, isRegistered: false, watcher: WatcherLiveness.Polling, isOwnerSessionActive: true, ownerSessionId: "c" },
      { slug: "z", slotDir: "/s/z", pr: { repo: "o/r", number: 10, url: "u10" }, isRegistered: false, watcher: WatcherLiveness.Polling },
    ],
    findings: [
      { key: "w", code: WatchFindingCode.BehindBase, severity: WatchFindingSeverity.Warning, subject: "o/r#7", message: "behind" },
      { key: "a", code: WatchFindingCode.WatcherDead, severity: WatchFindingSeverity.Alert, subject: "o/r#7", message: "dead" },
    ],
    recoveries: [{ ownerSessionId: "aaaaaaaa-1", slotSlug: "csv", slotDir: "/s/csv", prNumber: 7, reportKind: ServiceLoopReportKind.Event, outcome: WatcherRecoveryOutcome.Resumed }],
    serviceArms: [{ slug: "csv-export", prUrl: "u", outcome: ServiceArmOutcome.Armed }],
    reload: {
      decisions: [
        { sessionId: "d", action: ReloadAction.Defer, reason: "" },
        { sessionId: "m", action: ReloadAction.NotifyManual, reason: "" },
      ],
      respawnedSessionIds: ["r"],
      failedSessionIds: [],
      untrustedSessionIds: ["u"],
    },
  };

  it("renders every section, alerts before warnings", () => {
    const text = renderWatchStatus(snapshot, Date.parse(takenAt) + 3 * 60_000);
    expect(text).toContain("last tick 3m ago");
    expect(text).toContain("Sessions: 3 Claude (2 behind installed 2.0.0), 1 Codex");
    expect(text).toMatch(/background\s+busy\/working\s+1c714e7e watch service {2}C:\\repo/);
    expect(text).toContain("old-buil  [behind: 1.0.0]");
    expect(text).toContain("pre-log-  [behind: older than the install log]");
    expect(text).toContain("Coverage of open PRs: 3 watched, 1 deaf, 1 dead");
    expect(text).toMatch(/o\/a\s+watched 2 {2}deaf 0 {2}dead 1/);
    expect(text).toContain("Closed out this tick (PR merged or closed, nobody watching): merged-slot");
    expect(text).toMatch(/codex\s+active\s+codex-se/);
    expect(text).toContain("1 claude, 0 codex, 1 muggle MCP servers (1 orphaned), 1 PR watch loop processes");
    expect(text).toMatch(/o\/r#7\s+dead\s+registered\s+owner aaaaaaaa \(ended\) {2}open, ci failure, behind/);
    expect(text).toContain("owner b (unknown)");
    expect(text).toContain("owner c (active)");
    expect(text).toMatch(/no owner {2}status unavailable/);
    expect(text.indexOf("WATCHER_DEAD")).toBeLessThan(text.indexOf("BEHIND_BASE"));
    expect(text).toContain("session aaaaaaaa  resumed  csv PR #7 (event)");
    expect(text).toContain("Watch loops started by the watch:");
    expect(text).toContain("Plugin reload: 1 restarted, 0 failed, 1 deferred, 2 need /reload-plugins by hand");
  });

  it("leaves out recovery, reload, close-out and drift when nothing happened or nothing is known", () => {
    const quiet = renderWatchStatus({ ...snapshot, installedVersion: undefined, closedOutSlugs: [], recoveries: [], reload: undefined }, Date.parse(takenAt));
    expect(quiet).not.toContain("Recoveries:");
    expect(quiet).not.toContain("Plugin reload:");
    expect(quiet).not.toContain("Closed out");
    expect(quiet).not.toContain("[behind");
    expect(quiet).toContain("Sessions: 3 Claude, 1 Codex");
  });

  it("renders Remote Control coverage with every session it did not find connected", () => {
    const text = renderWatchStatus(
      {
        ...snapshot,
        remoteControl: {
          connectedSessionIds: ["c1", "c2"],
          decisions: [
            { sessionId: "c73813af-b961", name: "payment secret refac", action: ReloadAction.Respawn, reason: "no Remote Control link" },
            { sessionId: "1c714e7e-58b2", name: "watch service", action: ReloadAction.Defer, reason: "no Remote Control link — turn in flight (busy)" },
            { sessionId: "terminal-1", action: ReloadAction.NotifyManual, reason: "no Remote Control link — terminal session, run /remote-control in it" },
            { sessionId: "fa1a3b76-4c1e", name: "Continue from your 'To pick up' list now that the usage limit has reset", action: ReloadAction.Respawn, reason: "no Remote Control link" },
            { sessionId: "f9548732-d9a9", name: "numbering test cases", action: ReloadAction.Respawn, reason: "no Remote Control link" },
          ],
          respawnedSessionIds: ["c73813af-b961"],
          failedSessionIds: ["f9548732-d9a9"],
          untrustedSessionIds: ["fa1a3b76-4c1e"],
        },
      },
      Date.parse(takenAt),
    );
    expect(text).toContain("Remote Control: 2 connected, 1 restarted, 1 failed, 1 refused, 1 waiting, 1 skipped");
    expect(text).toMatch(/respawn\s+c73813af payment secret refac\s+no Remote Control link\n/);
    expect(text).toMatch(/fa1a3b76 Continue from your 'To pick up'\s+no Remote Control link — refused: its workspace takes no background restart/);
    expect(text).toMatch(/f9548732 numbering test cases\s+no Remote Control link — restart failed/);
    expect(text).toMatch(/defer\s+1c714e7e watch service\s+no Remote Control link — turn in flight \(busy\)/);
    expect(renderWatchStatus(snapshot, Date.parse(takenAt))).not.toContain("Remote Control:");
  });

  it("renders the Muggle MCP pass with every session it acted on or left for /mcp", () => {
    const text = renderWatchStatus(
      {
        ...snapshot,
        mcpRecover: {
          connectedSessionIds: ["c1", "c2", "c3"],
          decisions: [
            { sessionId: "6f573971-79d6", name: "org Capacity mng", action: ReloadAction.Respawn, reason: "no Muggle MCP server" },
            { sessionId: "b1d44745-0000", action: ReloadAction.Defer, reason: "no Muggle MCP server — confirming on the next tick" },
            { sessionId: "terminal-1", action: ReloadAction.NotifyManual, reason: "no Muggle MCP server — terminal session, run /mcp in it" },
            { sessionId: "a0944a7f-0000", name: "refused one", action: ReloadAction.Respawn, reason: "no Muggle MCP server" },
            { sessionId: "f9548732-d9a9", action: ReloadAction.Respawn, reason: "no Muggle MCP server" },
          ],
          respawnedSessionIds: ["6f573971-79d6"],
          failedSessionIds: ["f9548732-d9a9"],
          untrustedSessionIds: ["a0944a7f-0000"],
        },
      },
      Date.parse(takenAt),
    );
    expect(text).toContain("Muggle MCP: 3 connected, 1 restarted, 1 failed, 1 waiting, 2 need /mcp by hand");
    expect(text).toMatch(/respawn\s+6f573971 org Capacity mng\s+no Muggle MCP server\n/);
    expect(text).toMatch(/a0944a7f refused one\s+no Muggle MCP server — refused: its workspace takes no background restart, run \/mcp in it/);
    expect(text).toMatch(/f9548732\s+no Muggle MCP server — restart failed/);
    expect(text).toMatch(/defer\s+b1d44745\s+no Muggle MCP server — confirming on the next tick/);
    expect(renderWatchStatus(snapshot, Date.parse(takenAt))).not.toContain("Muggle MCP:");
  });

  it("renders each session a usage limit stopped with what became of it", () => {
    const text = renderWatchStatus(
      {
        ...snapshot,
        limitResumes: {
          decisions: [
            { sessionId: "b6c05c96-1111", name: "feishu export", action: LimitResumeAction.Continue, reason: "limit reset at 2026-10-29T21:20:00.000Z", noticeUuid: "n1", outcome: WatcherRecoveryOutcome.Resumed },
            { sessionId: "c0dda07c-2222", action: LimitResumeAction.Continue, reason: "limit reset at 2026-10-29T21:20:00.000Z", noticeUuid: "n2", outcome: WatcherRecoveryOutcome.ResumeForked },
            { sessionId: "f02d9168-3333", action: LimitResumeAction.Wait, reason: "limit resets at 2026-11-03T00:00:00.000Z", noticeUuid: "n3" },
            { sessionId: "terminal-1", action: LimitResumeAction.Skip, reason: "terminal session, continue it there", noticeUuid: "n4" },
          ],
        },
      },
      Date.parse(takenAt),
    );
    expect(text).toContain("Stopped at a usage limit: 1 continued, 1 failed, 1 waiting, 1 skipped");
    expect(text).toMatch(/continue\s+b6c05c96 feishu export\s+limit reset at 2026-10-29T21:20:00.000Z\n/);
    expect(text).toMatch(/continue\s+c0dda07c\s+limit reset at 2026-10-29T21:20:00.000Z — resume-forked/);
    expect(text).toMatch(/wait\s+f02d9168\s+limit resets at 2026-11-03/);
    expect(renderWatchStatus(snapshot, Date.parse(takenAt))).not.toContain("usage limit:");
  });

  it("renders a snapshot an earlier release wrote", () => {
    const legacy = { ...snapshot, coverage: undefined, closedOutSlugs: undefined, reload: { ...snapshot.reload, untrustedSessionIds: undefined } };
    const text = renderWatchStatus(legacy as unknown as WatchSnapshot, Date.parse(takenAt));
    expect(text).toContain("Coverage of open PRs: 0 watched, 0 deaf, 0 dead");
    expect(text).toContain("1 need /reload-plugins by hand");
  });
});
