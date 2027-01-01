import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ReloadAction,
  WatcherRecoveryOutcome,
  WatchServiceInstallOutcome,
  WatchFindingCode,
  WatchFindingSeverity,
  type WatchSnapshot,
} from "../../watch/types.js";

const serviceMock = vi.hoisted(() => ({
  createDefaultWatchTickDeps: vi.fn((options: unknown) => ({ options: options })),
  loadLastWatchSnapshot: vi.fn(),
  registerWatchSlot: vi.fn(),
  runReloadPluginsPass: vi.fn(),
  runWatchTick: vi.fn(),
  unregisterWatchSlot: vi.fn(),
  installWatchService: vi.fn(),
  uninstallWatchService: vi.fn(),
  applyWatchServicePreference: vi.fn(),
  applyWatchServiceChoice: vi.fn(),
  createDefaultWatchServiceInstallDeps: vi.fn(() => ({ platform: "win32" })),
}));

const isolationMock = vi.hoisted(() => ({
  runWithServiceGuard: vi.fn((_paths: unknown, _platform: unknown, run: () => unknown) => run()),
}));

const uploadMock = vi.hoisted(() => ({
  uploadWatchQosLedger: vi.fn(() => ({ outcome: "nothing-pending", sentCount: 0, skippedCount: 0 })),
}));

const stackMock = vi.hoisted(() => ({
  reapServiceStack: vi.fn(async () => []),
}));

const captureMock = vi.hoisted(() => ({
  runCaptureStep: vi.fn(),
  createDefaultCaptureDeps: vi.fn(() => ({ dataDir: "unused" })),
}));

const reviewMock = vi.hoisted(() => ({
  runReviewStep: vi.fn(),
  createDefaultReviewDeps: vi.fn(() => ({ dataDir: "unused-review" })),
}));

// Never the real steps: they read the machine's own transcripts and preferences, and call its code host CLIs.
vi.mock("../../taste-review/review-step.js", () => reviewMock);
vi.mock("../../taste-review/review-deps.js", () => reviewMock);
vi.mock("../../taste-capture/capture-step.js", () => captureMock);
vi.mock("../../taste-capture/capture-deps.js", () => captureMock);
vi.mock("../../watch/watch-service.js", () => serviceMock);
vi.mock("../../watch-qos/uploader.js", () => uploadMock);
vi.mock("../../watch/install-service.js", () => serviceMock);
vi.mock("../../watch/isolation/isolation-runtime.js", () => isolationMock);
vi.mock("../../watch/capabilities/capability-switches.js", () => ({ resolveCapabilityStates: () => [] }));
vi.mock("../../../packages/mcps/src/index.js", async () => ({
  PreferenceKey: (await import("../../../packages/mcps/src/shared/preferences-types.js")).PreferenceKey,
  resolvePreferences: () => ({ autoInstallWatchService: "ask" }),
  RuntimeTarget: (await import("../../../packages/mcps/src/shared/runtime-target-types.js")).RuntimeTarget,
  getActiveRuntimeTarget: () => "dev",
  reapServiceStack: stackMock.reapServiceStack,
}));

import {
  watchInstallCommand,
  watchRegisterCommand,
  watchReloadPluginsCommand,
  watchStatusCommand,
  watchTickCommand,
  watchUnregisterCommand,
} from "../../cli/watch.js";

const snapshot: WatchSnapshot = {
  takenAt: new Date().toISOString(),
  sessions: [],
  processes: [],
  slots: [],
  coverage: [],
  closedOutSlugs: [],
  findings: [
    { key: "a", code: WatchFindingCode.WatcherDead, severity: WatchFindingSeverity.Alert, subject: "o/r#1", message: "dead" },
    { key: "w", code: WatchFindingCode.BehindBase, severity: WatchFindingSeverity.Warning, subject: "o/r#1", message: "behind" },
  ],
  recoveries: [{ ownerSessionId: "o1", slotSlugs: ["s"], outcome: WatcherRecoveryOutcome.Resumed }],
};

let stdout: string;
let stderr: string;

beforeEach(() => {
  stdout = "";
  stderr = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  process.exitCode = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

describe("watchTickCommand", () => {
  it("runs a tick with the flag switches and prints a summary line", async () => {
    serviceMock.runWatchTick.mockReturnValue(snapshot);
    await watchTickCommand({ autoReload: false, recovery: true, remoteControl: false, limitResume: true, mcpRecover: false });
    expect(serviceMock.createDefaultWatchTickDeps).toHaveBeenCalledWith({
      isAutoReloadEnabled: false,
      isRecoveryEnabled: true,
      isRemoteControlKeptOn: false,
      isLimitResumeEnabled: true,
      isMcpRecoverEnabled: false,
      capabilities: [],
      isIsolated: true,
    });
    expect(isolationMock.runWithServiceGuard).toHaveBeenCalled();
    expect(stdout).toBe("muggle watch: 0 sessions, 0 PR watches, 2 findings (1 alerts), 1 owner sessions resumed\n");
  });

  it("uploads the watch quality ledger after the tick", async () => {
    serviceMock.runWatchTick.mockReturnValue(snapshot);
    uploadMock.uploadWatchQosLedger.mockClear();
    await watchTickCommand({ autoReload: false, recovery: false, remoteControl: false, limitResume: false, mcpRecover: false });
    expect(uploadMock.uploadWatchQosLedger).toHaveBeenCalledTimes(1);
  });

  it("captures chat choices after the watch pass and before the ledger upload", async () => {
    serviceMock.runWatchTick.mockReset().mockReturnValue(snapshot);
    uploadMock.uploadWatchQosLedger.mockClear();
    captureMock.runCaptureStep.mockClear();
    await watchTickCommand({ autoReload: false, recovery: false, remoteControl: false, limitResume: false, mcpRecover: false });
    expect(captureMock.runCaptureStep).toHaveBeenCalledWith({ dataDir: "unused" });
    const [captureOrder] = captureMock.runCaptureStep.mock.invocationCallOrder;
    expect(captureOrder).toBeGreaterThan(serviceMock.runWatchTick.mock.invocationCallOrder[0]);
    expect(captureOrder).toBeLessThan(uploadMock.uploadWatchQosLedger.mock.invocationCallOrder[0]);
  });

  it("stays silent and keeps the tick successful when capture throws", async () => {
    serviceMock.runWatchTick.mockReturnValue(snapshot);
    captureMock.runCaptureStep.mockImplementationOnce(() => {
      throw new Error("no claude");
    });
    await watchTickCommand({ autoReload: false, recovery: false, remoteControl: false, limitResume: false, mcpRecover: false });
    expect(stderr).toBe("");
    expect(stdout).toContain("muggle watch: 0 sessions");
    expect(process.exitCode).toBeUndefined();
  });

  it("collects review comments after chat capture", async () => {
    serviceMock.runWatchTick.mockReset().mockReturnValue(snapshot);
    captureMock.runCaptureStep.mockClear();
    reviewMock.runReviewStep.mockClear();
    await watchTickCommand({ autoReload: false, recovery: false, remoteControl: false, limitResume: false, mcpRecover: false });
    expect(reviewMock.runReviewStep).toHaveBeenCalledWith({ dataDir: "unused-review" });
    expect(reviewMock.runReviewStep.mock.invocationCallOrder[0]).toBeGreaterThan(captureMock.runCaptureStep.mock.invocationCallOrder[0]);
  });

  it("stays silent and keeps the tick successful when collection throws", async () => {
    serviceMock.runWatchTick.mockReturnValue(snapshot);
    reviewMock.runReviewStep.mockImplementationOnce(() => {
      throw new Error("no gh");
    });
    await watchTickCommand({ autoReload: false, recovery: false, remoteControl: false, limitResume: false, mcpRecover: false });
    expect(stderr).toBe("");
    expect(stdout).toContain("muggle watch: 0 sessions");
    expect(process.exitCode).toBeUndefined();
  });

  it("prints the snapshot as JSON on request", async () => {
    serviceMock.runWatchTick.mockReturnValue(snapshot);
    await watchTickCommand({ autoReload: true, recovery: true, remoteControl: true, limitResume: true, mcpRecover: true, json: true });
    expect(JSON.parse(stdout).findings).toHaveLength(2);
  });

  it("ends idle stack leases on every tick, so an idle stack stops without any session touching the ledger", async () => {
    serviceMock.runWatchTick.mockReturnValue(snapshot);
    stackMock.reapServiceStack.mockClear();
    await watchTickCommand({ autoReload: false, recovery: false, remoteControl: false, limitResume: false, mcpRecover: false });
    expect(stackMock.reapServiceStack).toHaveBeenCalledTimes(1);
  });

  it("still runs the watch when the stack reap fails", async () => {
    serviceMock.runWatchTick.mockReturnValue(snapshot);
    stackMock.reapServiceStack.mockRejectedValueOnce(new Error("ledger locked"));
    await watchTickCommand({ autoReload: false, recovery: false, remoteControl: false, limitResume: false, mcpRecover: false });
    expect(stdout).toContain("muggle watch: 0 sessions");
    expect(process.exitCode).toBeUndefined();
  });

  it("fails the process when the tick throws", async () => {
    serviceMock.runWatchTick.mockImplementation(() => {
      throw new Error("another muggle watch run holds the lock");
    });
    await watchTickCommand({ autoReload: true, recovery: true, remoteControl: true, limitResume: true, mcpRecover: true });
    expect(stderr).toBe("muggle watch: another muggle watch run holds the lock\n");
    expect(process.exitCode).toBe(1);
  });
});

describe("watchStatusCommand", () => {
  it("renders the last snapshot, or JSON on request", () => {
    serviceMock.loadLastWatchSnapshot.mockReturnValue(snapshot);
    watchStatusCommand({});
    expect(stdout).toContain("Findings: 2");
    stdout = "";
    watchStatusCommand({ json: true });
    expect(JSON.parse(stdout).takenAt).toBe(snapshot.takenAt);
  });

  it("explains how to start the service before the first tick", () => {
    serviceMock.loadLastWatchSnapshot.mockReturnValue(null);
    watchStatusCommand({});
    expect(stderr).toContain("install-muggle-watch.ps1");
    expect(process.exitCode).toBe(1);
  });
});

describe("watchReloadPluginsCommand", () => {
  const report = {
    decisions: [
      { sessionId: "s1", shortId: "s1", name: "fix", action: ReloadAction.Respawn, reason: "idle background session" },
      { sessionId: "s2", action: ReloadAction.Respawn, reason: "idle background session" },
      { sessionId: "s3", shortId: "s3", action: ReloadAction.Defer, reason: "turn in flight (busy)" },
      { sessionId: "s4", shortId: "s4", cwd: "/locked", action: ReloadAction.Respawn, reason: "idle background session" },
    ],
    respawnedSessionIds: ["s1"],
    failedSessionIds: ["s2"],
    untrustedSessionIds: ["s4"],
  };

  it("lists each session's decision after a real pass", () => {
    serviceMock.runReloadPluginsPass.mockReturnValue(report);
    watchReloadPluginsCommand({});
    expect(serviceMock.runReloadPluginsPass).toHaveBeenCalledWith(expect.anything(), false);
    expect(stdout).toContain("muggle watch reload-plugins: restarted 1");
    expect(stdout).toContain("respawn          fix  idle background session");
    expect(stdout).toContain("s2  idle background session (restart failed)");
    expect(stdout).toContain("s4  idle background session (left running: /locked refuses a background restart — run /reload-plugins in it)");
  });

  it("counts planned respawns in a dry run, and prints JSON on request", () => {
    serviceMock.runReloadPluginsPass.mockReturnValue({ ...report, respawnedSessionIds: [], failedSessionIds: [], untrustedSessionIds: [] });
    watchReloadPluginsCommand({ dryRun: true });
    expect(serviceMock.runReloadPluginsPass).toHaveBeenCalledWith(expect.anything(), true);
    expect(stdout).toContain("would restart 3");
    stdout = "";
    watchReloadPluginsCommand({ json: true });
    expect(JSON.parse(stdout).decisions).toHaveLength(4);
  });

  it("fails when sessions cannot be listed or the pass throws", () => {
    serviceMock.runReloadPluginsPass.mockReturnValue(null);
    watchReloadPluginsCommand({});
    expect(stderr).toContain("claude agents --json");
    serviceMock.runReloadPluginsPass.mockImplementation(() => {
      throw "locked";
    });
    watchReloadPluginsCommand({});
    expect(stderr).toContain("muggle watch: locked");
    expect(process.exitCode).toBe(1);
  });
});

describe("watchInstallCommand", () => {
  it("installs, uninstalls, or acts on the saved preference", () => {
    serviceMock.installWatchService.mockReturnValue({ outcome: WatchServiceInstallOutcome.Installed, detail: "task registered" });
    serviceMock.uninstallWatchService.mockReturnValue({ outcome: WatchServiceInstallOutcome.Removed, detail: "" });
    serviceMock.applyWatchServicePreference.mockReturnValue({ outcome: WatchServiceInstallOutcome.NotRequested, detail: "autoInstallWatchService is ask" });
    watchInstallCommand({ wait: false });
    watchInstallCommand({ wait: true, uninstall: true });
    watchInstallCommand({ wait: false, fromPreference: true });
    expect(serviceMock.installWatchService).toHaveBeenCalledWith({ platform: "win32" }, true);
    expect(serviceMock.applyWatchServicePreference).toHaveBeenCalledWith("ask", expect.anything(), true);
    expect(stdout).toBe(
      "muggle watch install: installed — task registered\nmuggle watch install: removed\nmuggle watch install: not-requested — autoInstallWatchService is ask\n",
    );
    expect(process.exitCode).toBeUndefined();
  });

  it("fails on an installer failure, and on an unsupported platform only when asked directly", () => {
    serviceMock.installWatchService.mockReturnValue({ outcome: WatchServiceInstallOutcome.Unsupported, detail: "add a crontab line" });
    serviceMock.applyWatchServicePreference.mockReturnValue({ outcome: WatchServiceInstallOutcome.Unsupported, detail: "add a crontab line" });
    watchInstallCommand({ wait: true, fromPreference: true });
    expect(process.exitCode).toBeUndefined();
    watchInstallCommand({ wait: true });
    expect(stderr).toBe("muggle watch: unsupported: add a crontab line\n");
    expect(process.exitCode).toBe(1);
    serviceMock.installWatchService.mockReturnValue({ outcome: WatchServiceInstallOutcome.Failed, detail: "access denied" });
    watchInstallCommand({ wait: true });
    expect(stderr).toContain("failed: access denied");
  });

  it("acts on the value muggle init just saved, where never removes the service", () => {
    serviceMock.applyWatchServiceChoice.mockReturnValue({ outcome: WatchServiceInstallOutcome.Removed, detail: "task MuggleWatch removed" });
    watchInstallCommand({ wait: false, fromInitChoice: true });
    expect(serviceMock.applyWatchServiceChoice).toHaveBeenCalledWith("ask", expect.anything(), true);
    expect(stdout).toBe("muggle watch install: removed — task MuggleWatch removed\n");
    expect(process.exitCode).toBeUndefined();
  });
});

describe("watchRegisterCommand / watchUnregisterCommand", () => {
  it("registers a slot and reports a refusal", () => {
    watchRegisterCommand({ slot: "/s/csv" });
    expect(serviceMock.registerWatchSlot).toHaveBeenCalledWith("/s/csv");
    expect(stdout).toBe("muggle watch: registered /s/csv\n");
    serviceMock.registerWatchSlot.mockImplementation(() => {
      throw new Error("/s/empty has no prs.json — arm the watch before registering it");
    });
    watchRegisterCommand({ slot: "/s/empty" });
    expect(stderr).toContain("has no prs.json");
    expect(process.exitCode).toBe(1);
  });

  it("says whether a slot was registered before unregistering it", () => {
    serviceMock.unregisterWatchSlot.mockReturnValueOnce(true).mockReturnValueOnce(false);
    watchUnregisterCommand({ slot: "/s/csv" });
    watchUnregisterCommand({ slot: "/s/csv" });
    expect(stdout).toBe("muggle watch: unregistered /s/csv\nmuggle watch: was not registered: /s/csv\n");
  });
});
