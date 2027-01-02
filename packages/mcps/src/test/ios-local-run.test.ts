/** Tests the local iOS run from the tool down to a fake Studio process: refusals, the job, secrets, stops and outcomes. */
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IosLocalRunJobKindEnum, type IIosRunResult } from "../mcp/local/types/index.js";
import { getIosToolchainPaths, writeIosSetupMarker } from "../shared/ios-toolchain/index.js";
import { createFakeSystem, type IFakeMachine } from "./ios-toolchain-fake-system.js";
import contract from "./fixtures/ios-local-run-contract.json" with { type: "json" };

const SECRET_VALUE = 'p4ss"word\\one';
const STUDIO_PATH = "/fake/studio/MuggleAI";
const ACCESS_TOKEN = "account-access-token";

const harness = vi.hoisted(() => ({
  dataDir: "",
  machine: {} as IFakeMachine,
  isSetUp: true,
  appPlatforms: '["iPhoneSimulator"]',
  studioPath: null as string | null,
  capabilities: [] as string[],
  events: [] as string[],
  logs: [] as unknown[],
  spawned: [] as { child: unknown; args: string[]; options: { env: NodeJS.ProcessEnv; detached?: boolean } }[],
  lockRequest: undefined as unknown,
  identityError: undefined as Error | undefined,
}));

vi.mock("../shared/data-dir.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../shared/data-dir.js")>()),
  getDataDir: () => harness.dataDir,
}));

vi.mock("../shared/config.js", () => ({
  getConfig: () => ({ logLevel: "silent", localQa: { dataDir: harness.dataDir, sessionsDir: path.join(harness.dataDir, "sessions") } }),
  getElectronAppDir: () => "/fake/studio",
  getElectronAppVersion: () => "0.0.0",
  resolveElectronAppPathOrNull: () => harness.studioPath,
}));

vi.mock("../shared/logger.js", () => {
  const record = (...entry: unknown[]) => void harness.logs.push(entry);
  const logger = { info: record, warn: record, error: record, debug: record, child: () => logger };
  return { getLogger: () => logger, createChildLogger: () => logger, resetLogger: () => undefined };
});

vi.mock("node:url", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:url")>();
  return {
    ...actual,
    fileURLToPath: (url: string | URL) =>
      String(url).includes("execution-service")
        ? path.join(harness.dataDir, "pkg", "dist", "mcp", "execution-service.js")
        : actual.fileURLToPath(url),
  };
});

vi.mock("../shared/llm-env-service.js", () => ({
  applyLlmEnvOverrides: (env: NodeJS.ProcessEnv) => ({ env: env, appliedNames: [] }),
}));

vi.mock("../shared/local-run-identity.js", () => ({
  resolveLocalRunIdentityAsync: async () => {
    if (harness.identityError) throw harness.identityError;
    return { userId: "user-1", email: "dev@example.com", accessToken: ACCESS_TOKEN };
  },
}));

vi.mock("../shared/ios-toolchain/ios-toolchain-system.js", () => {
  return {
    createIosToolchainSystem: () => {
      const system = createFakeSystem(harness.machine);
      const paths = getIosToolchainPaths(system.dataDirectory);
      for (const file of [paths.companionExecutable, paths.pythonExecutable, paths.clientExecutable]) {
        system.files.set(file, "");
      }
      if (harness.isSetUp) writeIosSetupMarker(system);
      const appInfo: Record<string, string> = {
        CFBundleSupportedPlatforms: harness.appPlatforms,
        CFBundleIdentifier: "com.example.shop",
        CFBundleExecutable: "Shop",
      };
      return {
        ...system,
        runCommand: async (request: Parameters<typeof system.runCommand>[0]) =>
          request.args.some((arg) => arg.endsWith(".app/Info.plist"))
            ? { exitCode: 0, stdout: appInfo[request.args[1]] }
            : await system.runCommand(request),
      };
    },
  };
});

vi.mock("../mcp/local/services/studio-run-session.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../mcp/local/services/studio-run-session.js")>()),
  readStudioCapabilitiesAsync: async () => harness.capabilities,
  resolveStudioLaunchAsync: async () => ({
    electronAppPath: harness.studioPath,
    isRunSessionDirSupported: harness.capabilities.includes("run-session-dir"),
  }),
}));

vi.mock("../mcp/local/services/local-execution-lock.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../mcp/local/services/local-execution-lock.js")>()),
  acquireLocalExecutionLock: async (request: unknown) => {
    harness.lockRequest = request;
    harness.events.push("lock");
    return { release: async () => void harness.events.push("release") };
  },
}));

class FakeStudio extends EventEmitter {
  pid: number | undefined = undefined;
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;

  end(code: number | null, signal: NodeJS.Signals | null = null): void {
    this.exitCode = code;
    this.signalCode = signal;
    this.emit("exit", code, signal);
    this.emit("close", code, signal);
  }
}

vi.mock("child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("child_process")>()),
  spawn: (_command: string, args: string[], options: { env: NodeJS.ProcessEnv }) => {
    const child = new FakeStudio();
    harness.events.push("spawn");
    harness.spawned.push({ child: child, args: args, options: options });
    return child;
  },
}));

import { cancelExecution } from "../mcp/local/services/execution-service.js";
import { executeIosLocalProof } from "../mcp/local/services/ios-local-run/index.js";
import { readRunView } from "../mcp/local/services/run-view/index.js";
import { SDK_LOG_ENV_NAMES } from "../mcp/local/services/studio-run-mode-constants.js";
import { putSecretSafeEntry } from "../mcp/local/services/secret-safe/secret-safe-store.js";
import { SecretSafeEntryKind } from "../mcp/local/services/secret-safe/secret-safe-types.js";
import { getRunResultStorageService, resetRunResultStorageService } from "../mcp/local/services/run-result-storage-service.js";
import { resetStorageService } from "../mcp/local/services/storage-service.js";
import { executeIosRunTool } from "../mcp/tools/local/ios-local-run-tools.js";
import { runWaitTool } from "../mcp/tools/local/run-handover-tools.js";

const tempDir = (): string => path.join(harness.dataDir, "temp");
const appPath = (): string => path.join(harness.dataDir, "build", "Shop.app");

const startTool = (input: Record<string, unknown> = {}) =>
  executeIosRunTool.execute({
    correlationId: "correlation-1",
    input: {
      appPath: appPath(),
      title: "Sign in",
      task: "Sign in and confirm the home screen appears.",
      cwd: harness.dataDir,
      ...input,
    },
  });

const nextStudio = async () => {
  await vi.waitFor(() => expect(harness.spawned, JSON.stringify([harness.events, harness.logs])).toHaveLength(1));
  const { child, args, options } = harness.spawned[0];
  const job = JSON.parse(fs.readFileSync(args[1], "utf-8"));
  return { studio: child as FakeStudio, args: args, options: options, job: job };
};

/** Studio writes here first, then renames. */
const leavePartialResult = (job: { resultFilePath: string }): void => fs.writeFileSync(`${job.resultFilePath}.partial`, "{");

const writeResult = (job: { resultFilePath: string; runId: string }, fields: Record<string, unknown> = {}): void =>
  fs.writeFileSync(job.resultFilePath, JSON.stringify({ ...contract.runResult, runId: job.runId, ...fields }));

const studioError = (message: string): string => `2027-01-01T10:00:00.000Z Error - ${message}. Stack: undefined \n`;

/** What Studio leaves in its runtime folder, and the marker that leads to it. */
const recordSteps = (runId: string, explanation: string): void => {
  const runtimeDir = path.join(harness.dataDir, "studio-runtime");
  fs.mkdirSync(path.join(runtimeDir, "actionscripts"), { recursive: true });
  fs.mkdirSync(path.join(runtimeDir, "screenshot"));
  fs.writeFileSync(path.join(runtimeDir, "screenshot", "step_000.jpg"), "");
  const steps = [{ briefExplanation: explanation, operation: { action: "tap" } }];
  fs.writeFileSync(path.join(runtimeDir, "actionscripts", "action-script.json"), JSON.stringify({ steps: steps }));
  fs.writeFileSync(path.join(tempDir(), `${runId}_runtime_dir.txt`), runtimeDir);
};

/** Every file under the data folder, except the secret's own source. */
const readEverythingWritten = (): string =>
  fs
    .readdirSync(harness.dataDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== "test.env")
    .map((entry) => fs.readFileSync(path.join(entry.parentPath, entry.name), "utf-8"))
    .join("\n");

const toJsonForm = (text: string): string => JSON.stringify(text).slice(1, -1);

const SECRET_FORMS = [
  SECRET_VALUE,
  toJsonForm(SECRET_VALUE),
  toJsonForm(toJsonForm(SECRET_VALUE)),
  encodeURIComponent(SECRET_VALUE),
];

const expectNoSecretIn = (text: string): void => {
  for (const form of SECRET_FORMS) expect(text).not.toContain(form);
};

const expectNothingStarted = (): void => {
  expect(harness.events).toEqual([]);
  expect(fs.existsSync(tempDir())).toBe(false);
  expect(fs.existsSync(path.join(harness.dataDir, "run-results"))).toBe(false);
};

beforeEach(() => {
  harness.dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ios-local-run-"));
  resetStorageService();
  resetRunResultStorageService();
  harness.machine = { xcodes: [{ appPath: "/Applications/Xcode.app", version: "26.1" }] };
  harness.isSetUp = true;
  harness.appPlatforms = '["iPhoneSimulator"]';
  harness.studioPath = STUDIO_PATH;
  harness.capabilities = ["run-session-dir", "ios-run"];
  harness.events = [];
  harness.logs = [];
  harness.spawned = [];
  harness.identityError = undefined;
  fs.mkdirSync(path.join(harness.dataDir, "pkg"));
  fs.writeFileSync(
    path.join(harness.dataDir, "pkg", "package.json"),
    JSON.stringify({ name: "@muggleai/works", version: "0.0.0", muggleConfig: { electronAppVersion: "0.0.0" } }),
  );
  fs.mkdirSync(appPath(), { recursive: true });
  fs.writeFileSync(path.join(appPath(), "Info.plist"), "");
  fs.writeFileSync(path.join(appPath(), "Shop"), "");
});

afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(harness.dataDir, { recursive: true, force: true });
});

describe.skipIf(process.platform === "win32")("refusals, in order and before anything is written or launched", () => {
  it.each([
    ["a machine that cannot run iOS", () => void (harness.machine = { platform: "linux" }), "Linux"],
    ["a Mac that is not set up", () => void (harness.isSetUp = false), "muggle ios-setup"],
    ["no Studio", () => void (harness.studioPath = null), "muggle setup"],
    ["a Studio without iOS runs", () => void (harness.capabilities = ["ios-viewer"]), "muggle upgrade"],
    ["an app built for a device", () => void (harness.appPlatforms = '["iPhoneOS"]'), "muggle ios-build"],
  ])("refuses %s", async (_name, arrange, nextStep) => {
    arrange();

    const outcome = await startTool();

    expect(outcome.isError).toBe(true);
    expect(outcome.content).toContain("iOS test not started.");
    expect(outcome.content).toContain(nextStep);
    expectNothingStarted();
  });

  it("names the earliest problem when everything is wrong", async () => {
    harness.isSetUp = false;
    harness.capabilities = [];
    harness.appPlatforms = '["iPhoneOS"]';
    expect((await startTool()).content).toContain("muggle ios-setup");

    harness.isSetUp = true;
    expect((await startTool()).content).toContain("muggle upgrade");
  });

  it("refuses an unknown secret by its reference", async () => {
    const outcome = await startTool({ safeRefs: { shop_password: "safe:nothing_here" } });
    expect(outcome).toMatchObject({ isError: true });
    expect(outcome.content).toContain("safe:nothing_here");
    expectNothingStarted();
  });

  it("never repeats a value passed in place of a reference", async () => {
    const refusal = await startTool({ safeRefs: { shop_password: SECRET_VALUE } }).catch((error: unknown) => error);
    expect(String(refusal)).toContain("must be safe:<name>");
    expectNoSecretIn(JSON.stringify(refusal) + String(refusal));
    expectNothingStarted();
  });

  it("refuses two secret names that would share one variable", async () => {
    await expect(startTool({ safeRefs: { "a-b": "safe:one", a_b: "safe:two" } })).rejects.toThrow("differ only in case");
  });
});

describe.skipIf(process.platform === "win32")("a run", () => {
  it("gives Studio the job, stores its result and says the run stays on this Mac", async () => {
    const running = startTool({ maxSteps: 12, timeoutMs: 60_000, permissions: ["photos"] });
    const { studio, args, options, job } = await nextStudio();

    expect(args).toEqual([
      "ios-run",
      path.join(tempDir(), `${job.runId}_input.json`),
      "",
      path.join(tempDir(), `${job.runId}_auth.json`),
      "--show-ui",
    ]);
    expect(options.detached).toBe(true);
    expect(job).toEqual({
      kind: "run",
      runId: job.runId,
      resultFilePath: path.join(tempDir(), `${job.runId}_ios_result.json`),
      toolPaths: { xcodePath: "/Applications/Xcode.app", driverDir: expect.stringMatching(/driver$/) },
      templateSimulatorUdid: "TEMPLATE-UDID",
      appPath: appPath(),
      title: "Sign in",
      task: "Sign in and confirm the home screen appears.",
      caps: { maxSteps: 12, stepTimeoutMs: 90_000, runTimeoutMs: 60_000 },
      permissions: ["photos"],
      secrets: [],
    });
    expect(harness.lockRequest).toMatchObject({ cwd: harness.dataDir, runTimeoutMs: 660_000, isExclusive: false });
    if (process.platform !== "win32") {
      for (const filePath of [args[1], args[3]]) expect(fs.statSync(filePath).mode & 0o777).toBe(0o600);
    }

    writeResult(job);
    studio.end(0);
    const outcome = await running;

    expect(outcome.isError).toBe(false);
    expect(outcome.content).toContain("**Status:** passed");
    expect(outcome.content).toContain("stays on this Mac");
    expect(outcome.data).toMatchObject({ status: "passed", studioReturnedResult: { headline: "Signed in" } });
    expect(harness.events).toEqual(["lock", "spawn", "release"]);
    expect(fs.readdirSync(tempDir())).toEqual([]);
  });

  it.each([
    [{ status: "failed", verdict: "failed" }, "failed", true],
    [{ status: "failed", verdict: "goal_unachievable" }, "failed", true],
    [{ status: "cancelled", verdict: null }, "cancelled", true],
    [{ status: "inconclusive", inconclusiveReason: "insufficient_balance", verdict: null }, "inconclusive", false],
  ])("records Studio's result %o", async (fields, status, isError) => {
    const running = startTool();
    const { studio, job } = await nextStudio();
    writeResult(job, fields);
    studio.end(0);

    expect(await running).toMatchObject({ isError: isError, data: { status: status } });
  });

  it.each([
    ["by default", undefined, undefined, true],
    ["never, when the preference says so", "never", true, false],
    ["always, when the preference says so", "always", false, true],
    ["not when the caller asks to hide it", "ask", false, false],
  ])("shows its window %s", async (_name, preference, showUi, isShown) => {
    if (preference !== undefined) {
      fs.writeFileSync(
        path.join(harness.dataDir, "preferences.json"),
        JSON.stringify({ version: 1, preferences: { showElectronBrowser: preference } }),
      );
    }
    const running = startTool({ showUi: showUi });
    const { studio, args } = await nextStudio();
    studio.end(1);
    await running;

    expect(args.includes("--show-ui")).toBe(isShown);
  });

  it.each([
    ["its exit message", "Unable to authenticate: Token expired.", "Unable to authenticate: Token expired."],
    ["a forced exit's message", "Force quitting: It did not clean up.", "It did not clean up."],
  ])("gives %s when Studio leaves no result", async (_name, logged, shown) => {
    const running = startTool();
    const { studio } = await nextStudio();
    for (const message of ["an earlier problem", logged, "Force quitting: App.exit() timed out, forcing process termination"]) {
      studio.stderr.emit("data", Buffer.from(studioError(message)));
    }
    studio.end(23);

    const outcome = await running;
    expect(outcome.content).toContain(`**Error:** Studio ended without a result (exit code 23): ${shown}\n`);
  });

  it.each([
    ["exits without a result", (studio: FakeStudio) => studio.end(1)],
    ["is killed", (studio: FakeStudio) => studio.end(null, "SIGKILL")],
    ["cannot start", (studio: FakeStudio) => void studio.emit("error", new Error("spawn EACCES"))],
  ])("is inconclusive, never failed, when Studio %s", async (_name, endStudio) => {
    const running = startTool();
    const { studio, job } = await nextStudio();
    leavePartialResult(job);
    endStudio(studio);

    const outcome = await running;

    expect(outcome.data).toMatchObject({ status: "inconclusive", inconclusiveReason: "harness_fault" });
    expect(outcome.content).toContain("**Status:** inconclusive");
    expect(harness.events).toEqual(["lock", "spawn", "release"]);
    expect(fs.readdirSync(tempDir())).toEqual([]);
  });

  it("keeps the model SDKs' request logging out of Studio", async () => {
    for (const name of SDK_LOG_ENV_NAMES) vi.stubEnv(name, "debug");
    const running = startTool();
    const { studio, options } = await nextStudio();
    studio.end(1);
    await running;
    vi.unstubAllEnvs();

    expect(SDK_LOG_ENV_NAMES).toEqual(["ANTHROPIC_LOG", "DEBUG", "OPENAI_LOG"]);
    for (const name of SDK_LOG_ENV_NAMES) expect(options.env).not.toHaveProperty(name);
    expect(options.env.PATH).toBe(process.env.PATH);
  });

  it("puts the steps Studio recorded where the run view reads them", async () => {
    const running = startTool();
    const { studio, job } = await nextStudio();
    recordSteps(job.runId, "Open the sign-in form.");
    writeResult(job);
    studio.end(0);
    await running;

    const view = readRunView(job.runId);
    expect(view.steps).toMatchObject([{ action: "tap", explanation: "Open the sign-in form." }]);
    expect(view.screenshotCount).toBe(1);
  });

  it("never takes another run's folder when Studio left no marker", async () => {
    const running = startTool();
    const { studio, job } = await nextStudio();
    studio.end(1);
    await running;

    expect(fs.existsSync(path.join(harness.dataDir, "sessions", job.runId, "electron-runtime"))).toBe(false);
  });

  it("releases the lock when sign-in fails", async () => {
    harness.identityError = new Error("Not signed in.");
    expect(await startTool()).toEqual({ content: "iOS test not started. Not signed in.", isError: true });
    expect(harness.events).toEqual(["lock", "release"]);
  });
});

describe("waiting for a run", () => {
  it.each([
    ["inconclusive", { inconclusiveReason: "model_unreachable" }, false],
    ["failed", {}, true],
  ])("reports one that ended %s", async (status, fields, isError) => {
    const storage = getRunResultStorageService();
    const run = storage.createIosRunResult({
      title: "Sign in",
      appPath: appPath(),
      localExecutionContext: { runByUserId: "user-1", machineHostname: "mac", osInfo: "darwin", electronAppVersion: "0", mcpServerVersion: "0" },
    });
    storage.updateRunResult(run.id, { status: status, ...fields } as Partial<IIosRunResult>);

    const outcome = await runWaitTool.execute({ correlationId: "correlation-1", input: { runId: run.id } });

    expect(outcome.isError).toBe(isError);
    expect(outcome.content).toContain(`## Local run ${status}`);
  });
});

describe.skipIf(process.platform === "win32")("stopping", () => {
  const stopRequest = (runId: string): string => path.join(tempDir(), `${runId}_stop_requested`);

  it("asks Studio to stop on cancel, and records the run as cancelled", async () => {
    const running = startTool();
    const { studio, job } = await nextStudio();

    expect(cancelExecution({ runId: job.runId })).toBe(true);
    await vi.waitFor(() => expect(fs.readFileSync(stopRequest(job.runId), "utf-8")).toBe("cancelled"));
    expect(harness.events).toEqual(["lock", "spawn"]);
    studio.end(0);

    const outcome = await running;
    expect(outcome.data).toMatchObject({ status: "cancelled", stopReason: "cancelled" });
    expect(outcome.content).not.toContain("may remain");
    expect(harness.events).toContain("release");
  });

  it("gives Studio 210 seconds to delete its simulator, then stops everything it started and says one may remain", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const kill = vi.spyOn(process, "kill").mockReturnValue(true);
    const running = startTool();
    const { studio, job } = await nextStudio();
    studio.pid = 4242;
    cancelExecution({ runId: job.runId });
    await vi.waitFor(() => expect(fs.existsSync(stopRequest(job.runId))).toBe(true));

    await vi.advanceTimersByTimeAsync(209_000);
    expect(kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(kill).toHaveBeenCalledWith(-4242, "SIGTERM");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(kill).toHaveBeenCalledWith(-4242, "SIGKILL");

    studio.end(null, "SIGKILL");
    const outcome = await running;
    expect(outcome.data).toMatchObject({ status: "cancelled" });
    expect(outcome.content).toContain("A test simulator may remain on this Mac");
    kill.mockRestore();
  });

  it("asks Studio to stop once its own limit and the simulator allowance have passed", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const running = startTool({ timeoutMs: 1_000 });
    const { studio, job } = await nextStudio();

    await vi.advanceTimersByTimeAsync(600_999);
    expect(fs.existsSync(stopRequest(job.runId))).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await vi.waitFor(() => expect(fs.readFileSync(stopRequest(job.runId), "utf-8")).toBe("timeout"));
    studio.end(0);

    expect((await running).data).toMatchObject({ status: "inconclusive", inconclusiveReason: "run_timed_out" });
  });

  it("says a simulator may remain when a timed-out Studio wrote its result but had to be killed", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const running = startTool({ timeoutMs: 1_000 });
    const { studio, job } = await nextStudio();
    await vi.advanceTimersByTimeAsync(601_000);
    await vi.waitFor(() => expect(fs.existsSync(stopRequest(job.runId))).toBe(true));
    writeResult(job);
    await vi.advanceTimersByTimeAsync(210_000);
    studio.end(null, "SIGKILL");

    const outcome = await running;
    expect(outcome.data).toMatchObject({ status: "passed" });
    expect(outcome.content).toContain("A test simulator may remain on this Mac");
  });
});

describe.skipIf(process.platform === "win32")("secrets", () => {
  const startWithSecret = () => {
    const envFile = path.join(harness.dataDir, "test.env");
    fs.writeFileSync(envFile, `SHOP_PASSWORD='${SECRET_VALUE}'\n`);
    putSecretSafeEntry({
      name: "shop_login",
      description: "Shop password",
      kind: SecretSafeEntryKind.File,
      filePath: envFile,
      fileKey: "SHOP_PASSWORD",
    });
    return startTool({ safeRefs: { shop_password: "safe:shop_login" } });
  };

  it("stay out of every copy of the steps, and of the run view", async () => {
    const running = startWithSecret();
    const { studio, job } = await nextStudio();
    recordSteps(job.runId, `Type ${SECRET_VALUE}`);
    writeResult(job);
    studio.end(0);
    await running;

    expect(readRunView(job.runId).steps[0].explanation).toBe("Type [secret]");
    fs.rmSync(path.join(harness.dataDir, "studio-runtime"), { recursive: true });
    expectNoSecretIn(readEverythingWritten());
  });

  it.each(SECRET_FORMS)("are masked where Studio prints %s", async (form) => {
    const running = startWithSecret();
    const { studio, job } = await nextStudio();
    studio.stdout.emit("data", Buffer.from(`typed ${form} now\n`));
    studio.stderr.emit("data", Buffer.from(studioError(`Could not type ${form}`)));
    studio.end(-1);
    const outcome = await running;

    expect(outcome.content).toContain("Could not type [secret]\n");
    expect(fs.readFileSync(path.join(harness.dataDir, "sessions", job.runId, "stdout.log"), "utf-8")).toBe("typed [secret] now\n");
    expectNoSecretIn(readEverythingWritten());
  });

  it.each([
    ["a result", (studio: FakeStudio) => studio.end(0)],
    ["a kill signal", (studio: FakeStudio) => studio.end(null, "SIGSEGV")],
    ["a launch failure", (studio: FakeStudio) => void studio.emit("error", new Error("spawn EACCES"))],
  ])("reach Studio by environment only, through %s", async (_name, endStudio) => {
    const running = startWithSecret();
    const { studio, args, options, job } = await nextStudio();

    expect(options.env.MUGGLE_SAFE_SHOP_PASSWORD).toBe(SECRET_VALUE);
    expect(job.secrets).toEqual([{ name: "shop_password", environmentVariableName: "MUGGLE_SAFE_SHOP_PASSWORD" }]);
    expectNoSecretIn(args.join(" "));
    expectNoSecretIn(readEverythingWritten());

    studio.stdout.emit("data", Buffer.from(`typing ${SECRET_VALUE.slice(0, 5)}`));
    studio.stdout.emit("data", Buffer.from(`${SECRET_VALUE.slice(5)} now\n`));
    studio.stderr.emit("data", Buffer.from(JSON.stringify({ typed: SECRET_VALUE })));
    writeResult(job, {
      headline: `Typed ${SECRET_VALUE}`,
      summary: SECRET_VALUE,
      evidence: SECRET_VALUE,
      steps: [{ ...contract.runResult.steps[0], description: `Type ${SECRET_VALUE}` }],
    });
    endStudio(studio);
    const outcome = await running;
    await new Promise((resolve) => setTimeout(resolve, 20));

    expectNoSecretIn(`${outcome.content}${JSON.stringify(outcome.data)}`);
    expectNoSecretIn(JSON.stringify(harness.logs));
    expect(JSON.stringify(harness.logs)).not.toContain(ACCESS_TOKEN);
    const written = readEverythingWritten();
    expectNoSecretIn(written);
    expect(written).not.toContain(ACCESS_TOKEN);
    expect((outcome.data as IIosRunResult).id).toBe(job.runId);
  });
});

describe("setup's check", () => {
  const startProof = () => {
    const runId = contract.proofJob.runId;
    const job = {
      ...contract.proofJob,
      kind: IosLocalRunJobKindEnum.Proof as const,
      resultFilePath: path.join(tempDir(), `${runId}_ios_result.json`),
    };
    return { job: job, proof: executeIosLocalProof(job) };
  };

  it("runs the job through the same launcher, without sign-in or a run record", async () => {
    vi.stubEnv("DEBUG", "*");
    const { job, proof } = startProof();
    const { studio, args, options, job: writtenJob } = await nextStudio();
    vi.unstubAllEnvs();

    expect(args).toEqual(["ios-run", path.join(tempDir(), `${job.runId}_input.json`), "", ""]);
    expect(writtenJob).toEqual(job);
    expect(options.env).not.toHaveProperty("DEBUG");
    fs.writeFileSync(job.resultFilePath, JSON.stringify(contract.proofResult));
    studio.end(0);

    expect(await proof).toEqual(contract.proofResult);
    expect(harness.events).toEqual(["lock", "spawn", "release"]);
    expect(fs.readdirSync(tempDir())).toEqual([]);
    expect(fs.existsSync(path.join(harness.dataDir, "run-results"))).toBe(false);
  });

  it.each([
    ["exits", (studio: FakeStudio) => studio.end(1)],
    ["is killed", (studio: FakeStudio) => studio.end(null, "SIGKILL")],
  ])("returns nothing when Studio %s without a result", async (_name, endStudio) => {
    const { job, proof } = startProof();
    const { studio } = await nextStudio();
    leavePartialResult(job);
    endStudio(studio);

    expect(await proof).toBeUndefined();
    expect(harness.events).toEqual(["lock", "spawn", "release"]);
    expect(fs.readdirSync(tempDir())).toEqual([]);
  });

  it("says a simulator may remain when Studio had to be killed", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { job, proof } = startProof();
    const { studio } = await nextStudio();
    await vi.advanceTimersByTimeAsync(600_000);
    await vi.waitFor(() => expect(fs.existsSync(path.join(tempDir(), `${job.runId}_stop_requested`))).toBe(true));
    await vi.advanceTimersByTimeAsync(210_000);
    studio.end(null, "SIGKILL");

    await expect(proof).rejects.toThrow("A test simulator may remain on this Mac");
  });

  it("says so when Studio cannot start", async () => {
    const { proof } = startProof();
    (await nextStudio()).studio.emit("error", new Error("spawn EACCES"));

    await expect(proof).rejects.toThrow("spawn EACCES");
    expect(harness.events).toEqual(["lock", "spawn", "release"]);
  });
});
