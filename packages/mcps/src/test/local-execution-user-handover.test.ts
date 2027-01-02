/**
 * A local run whose Studio waits for the person at the computer: its time limit stops counting for the wait and
 * resumes with what was left, it keeps its place in the local-execution lock, its record shows the wait and then the
 * outcome, and the caller hears each change.
 */
import { EventEmitter } from "node:events";
import * as fs from "fs/promises";
import * as os from "node:os";
import * as path from "path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const RUN_ID = "33333333-3333-4333-8333-333333333333";
const ONE_MINUTE_MS = 60_000;
const RUN_LIMIT_MS = 3 * ONE_MINUTE_MS;
const INSTRUCTION = "Type the security code X texted you, then click Resume";

const harness = vi.hoisted(() => ({ dataDir: "", spawnedChildren: [] as unknown[] }));

vi.mock("../shared/config.js", () => ({
  getConfig: () => ({ logLevel: "silent", localQa: { dataDir: harness.dataDir } }),
  getElectronAppDir: () => "/fake/electron",
  getElectronAppVersion: () => "0.0.0",
  resolveElectronAppPathOrNull: () => "/fake/electron/MuggleAI.exe",
}));

vi.mock("../shared/logger.js", () => {
  const noop = () => undefined;
  const fakeLogger = { info: noop, warn: noop, error: noop, debug: noop, child: () => fakeLogger };
  return { getLogger: () => fakeLogger, createChildLogger: () => fakeLogger, resetLogger: noop };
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

const lockHandle = {
  release: vi.fn(async () => undefined),
  yieldForSessionWait: vi.fn(async () => undefined),
  reclaimAfterSessionWait: vi.fn(async () => undefined),
  extendHoldDeadline: vi.fn(async (_extensionMs: number) => undefined),
};

vi.mock("../mcp/local/services/local-execution-lock.js", () => ({
  acquireLocalExecutionLock: async () => lockHandle,
}));

const updateRunResult = vi.fn();

vi.mock("../mcp/local/services/index.js", () => ({
  getAuthService: () => ({
    getRenewedAuthStatus: async () => ({ authenticated: true, userId: "user-1" }),
    loadStoredAuth: () => ({ accessToken: "token", email: "user@example.com", userId: "user-1" }),
  }),
  getRunResultStorageService: () => ({
    createRunResult: () => ({ id: RUN_ID }),
    createTestScript: () => ({ id: "local-script-1" }),
    updateRunResult: updateRunResult,
    updateTestScript: vi.fn(),
  }),
  getStorageService: () => ({ getSessionsDir: () => path.join(harness.dataDir, "sessions") }),
}));

class FakeStudioProcess extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  kill = vi.fn((signal?: NodeJS.Signals) => {
    this.exit(null, signal ?? "SIGTERM");
    return true;
  });

  exit(code: number | null, signal: NodeJS.Signals | null): void {
    this.exitCode = code;
    this.signalCode = signal;
    this.emit("close", code, signal);
  }

  printLine(stdoutLine: string): void {
    this.stdout.emit("data", Buffer.from(`${stdoutLine}\n`));
  }
}

vi.mock("child_process", () => ({
  spawn: () => {
    const child = new FakeStudioProcess();
    harness.spawnedChildren.push(child);
    return child;
  },
}));

// The machine's own local safe stays out of the run under test.
vi.mock("../mcp/local/services/run-answer/run-secret-entries.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../mcp/local/services/run-answer/run-secret-entries.js")>()),
  listSecretEntryMetadata: () => [],
}));

import { executeReplay, executeTestGeneration } from "../mcp/local/services/execution-service.js";
import { resolveLongestHandoverWaitMs } from "../mcp/local/services/studio-user-handover-marker.js";
import {
  type RunUserHandoverListener,
  UserHandoverOutcomeEnum,
  UserHandoverStateEnum,
} from "../mcp/local/services/studio-user-handover-types.js";

const _waitingLine = (stepNumber: number): string =>
  `[muggle-user-handover] {"state":"waiting","instruction":"${INSTRUCTION}","stepNumber":${stepNumber},"timeoutSeconds":300}`;

const _endedLine = (stepNumber: number, outcome: UserHandoverOutcomeEnum): string =>
  `[muggle-user-handover] {"state":"ended","instruction":"${INSTRUCTION}","stepNumber":${stepNumber},"outcome":"${outcome}"}`;

const _startReplay = (overrides: { userHandoverTimeoutSeconds?: number; onUserHandover?: RunUserHandoverListener } = {}) =>
  executeReplay({
    testScript: {
      id: "ts-1",
      name: "Sign in by phone",
      testCaseId: "tc-1",
      projectId: "proj-1",
      useCaseId: "uc-1",
      url: "https://app.example.com",
      actionScriptId: "as-1",
    } as never,
    actionScript: [],
    testCaseDescription: "Sign in with the seeded phone number",
    localUrl: "http://localhost:3000",
    cwd: "/repo",
    timeoutMs: RUN_LIMIT_MS,
    ...overrides,
  });

const _startGeneration = (overrides: { userHandoverTimeoutSeconds?: number; onUserHandover?: RunUserHandoverListener } = {}) =>
  executeTestGeneration({
    testCase: {
      id: "tc-1",
      title: "Sign in by phone",
      description: "Sign in with the seeded phone number",
      goal: "Reach the home timeline",
      expectedResult: "Home timeline shown",
      projectId: "proj-1",
      useCaseId: "uc-1",
      url: "https://app.example.com",
    } as never,
    localUrl: "http://localhost:3000",
    cwd: "/repo",
    timeoutMs: RUN_LIMIT_MS,
    ...overrides,
  });

const _spawnedStudio = async (): Promise<FakeStudioProcess> => {
  await vi.waitFor(() => expect(harness.spawnedChildren).toHaveLength(1));
  return harness.spawnedChildren[0] as FakeStudioProcess;
};

const _readInputFile = async (): Promise<{ actionParams: Record<string, unknown> }> =>
  JSON.parse(await fs.readFile(path.join(harness.dataDir, "temp", `${RUN_ID}_input.json`), "utf-8"));

const _recordedHandovers = (): unknown[] =>
  updateRunResult.mock.calls
    .map((updateCall) => (updateCall[1] as { userHandover?: unknown }).userHandover)
    .filter((userHandover) => userHandover !== undefined);

beforeEach(async () => {
  harness.dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "muggle-user-handover-"));
  await fs.mkdir(path.join(harness.dataDir, "pkg"), { recursive: true });
  await fs.writeFile(
    path.join(harness.dataDir, "pkg", "package.json"),
    JSON.stringify({ name: "@muggleai/works", version: "0.0.0", muggleConfig: { electronAppVersion: "0.0.0" } }),
  );
  harness.spawnedChildren = [];
  updateRunResult.mockClear();
  lockHandle.release.mockClear();
  lockHandle.yieldForSessionWait.mockClear();
  lockHandle.extendHoldDeadline.mockClear();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
});

afterEach(async () => {
  vi.useRealTimers();
  await fs.rm(harness.dataDir, { recursive: true, force: true });
});

describe("a run's time limit around a handover", () => {
  it("does not time out a run with a 2-minute wait inside its 3-minute limit", async () => {
    const runPromise = _startReplay();
    const studio = await _spawnedStudio();

    await vi.advanceTimersByTimeAsync(ONE_MINUTE_MS);
    studio.printLine(_waitingLine(3));
    await vi.advanceTimersByTimeAsync(2 * ONE_MINUTE_MS);
    studio.printLine(_endedLine(3, UserHandoverOutcomeEnum.Resumed));
    await vi.advanceTimersByTimeAsync(2 * ONE_MINUTE_MS - 1_000);
    studio.exit(0, null);

    const runResult = await runPromise;
    expect(runResult.status).toBe("passed");
  });

  it("still counts the time before and after the wait", async () => {
    const runPromise = _startReplay();
    const studio = await _spawnedStudio();

    await vi.advanceTimersByTimeAsync(ONE_MINUTE_MS);
    studio.printLine(_waitingLine(3));
    await vi.advanceTimersByTimeAsync(2 * ONE_MINUTE_MS);
    studio.printLine(_endedLine(3, UserHandoverOutcomeEnum.Resumed));
    await vi.advanceTimersByTimeAsync(2 * ONE_MINUTE_MS);
    studio.exit(0, null);

    const runResult = await runPromise;
    expect(runResult.status).toBe("failed");
    expect(runResult.errorMessage).toContain("exceeded its 180000ms time limit");
  });

  it("leaves out both waits of a run with two handovers", async () => {
    const runPromise = _startReplay();
    const studio = await _spawnedStudio();

    await vi.advanceTimersByTimeAsync(ONE_MINUTE_MS);
    studio.printLine(_waitingLine(3));
    await vi.advanceTimersByTimeAsync(4 * ONE_MINUTE_MS);
    studio.printLine(_endedLine(3, UserHandoverOutcomeEnum.Resumed));
    await vi.advanceTimersByTimeAsync(ONE_MINUTE_MS);
    studio.printLine(_waitingLine(5));
    await vi.advanceTimersByTimeAsync(4 * ONE_MINUTE_MS);
    studio.printLine(_endedLine(5, UserHandoverOutcomeEnum.Resumed));
    await vi.advanceTimersByTimeAsync(ONE_MINUTE_MS - 1_000);
    studio.exit(0, null);

    expect((await runPromise).status).toBe("passed");
    expect(lockHandle.extendHoldDeadline).toHaveBeenCalledTimes(2);
  });

  it("only records an ending with no wait before it, leaving the limit counting", async () => {
    const runPromise = _startReplay();
    const studio = await _spawnedStudio();

    await vi.advanceTimersByTimeAsync(ONE_MINUTE_MS);
    studio.printLine(_endedLine(2, UserHandoverOutcomeEnum.NoWindow));
    await vi.advanceTimersByTimeAsync(2 * ONE_MINUTE_MS);
    studio.exit(1, null);

    const runResult = await runPromise;
    expect(runResult.errorMessage).toContain("exceeded its 180000ms time limit");
    expect(_recordedHandovers()).toEqual([
      expect.objectContaining({ state: UserHandoverStateEnum.Ended, stepNumber: 2, outcome: UserHandoverOutcomeEnum.NoWindow }),
    ]);
    expect(lockHandle.extendHoldDeadline).not.toHaveBeenCalled();
  });
});

describe("a run's lock through a handover", () => {
  it("keeps the lock and moves its deadline later by the longest wait", async () => {
    const runPromise = _startReplay();
    const studio = await _spawnedStudio();

    studio.printLine(_waitingLine(3));
    expect(lockHandle.extendHoldDeadline).toHaveBeenCalledWith(
      resolveLongestHandoverWaitMs({ state: UserHandoverStateEnum.Waiting, instruction: INSTRUCTION, stepNumber: 3, timeoutSeconds: 300 }),
    );
    expect(lockHandle.yieldForSessionWait).not.toHaveBeenCalled();
    expect(lockHandle.release).not.toHaveBeenCalled();

    studio.printLine(_endedLine(3, UserHandoverOutcomeEnum.Resumed));
    studio.exit(0, null);
    await runPromise;
    expect(lockHandle.release).toHaveBeenCalledTimes(1);
  });
});

describe("a run's handover record", () => {
  it("shows the wait, then its outcome, and tells the caller each change", async () => {
    const onUserHandover = vi.fn();
    const runPromise = _startReplay({ onUserHandover: onUserHandover });
    const studio = await _spawnedStudio();

    studio.printLine(_waitingLine(3));
    await vi.advanceTimersByTimeAsync(ONE_MINUTE_MS);
    studio.printLine(_endedLine(3, UserHandoverOutcomeEnum.StoppedByPerson));
    studio.exit(1, null);
    await runPromise;

    const waitingHandover = {
      state: UserHandoverStateEnum.Waiting,
      instruction: INSTRUCTION,
      stepNumber: 3,
      startedAt: expect.any(String),
    };
    expect(_recordedHandovers()).toEqual([
      waitingHandover,
      { ...waitingHandover, state: UserHandoverStateEnum.Ended, outcome: UserHandoverOutcomeEnum.StoppedByPerson },
    ]);
    expect(updateRunResult.mock.calls[0][0]).toBe(RUN_ID);
    expect(onUserHandover.mock.calls.map((listenerCall) => listenerCall[0])).toEqual(_recordedHandovers());
  });

  it("records a generation's handover the same way", async () => {
    const onUserHandover = vi.fn();
    const runPromise = _startGeneration({ onUserHandover: onUserHandover });
    const studio = await _spawnedStudio();

    studio.printLine(_waitingLine(2));
    studio.printLine(_endedLine(2, UserHandoverOutcomeEnum.Resumed));
    studio.exit(26, null);
    await runPromise;

    expect(_recordedHandovers()).toEqual([
      expect.objectContaining({ state: UserHandoverStateEnum.Waiting, stepNumber: 2 }),
      expect.objectContaining({ state: UserHandoverStateEnum.Ended, outcome: UserHandoverOutcomeEnum.Resumed }),
    ]);
    expect(onUserHandover).toHaveBeenCalledTimes(2);
    expect(lockHandle.extendHoldDeadline).toHaveBeenCalledTimes(1);
  });
});

describe("the run's input file", () => {
  it("carries the caller's handover time limit for a replay and a generation", async () => {
    const replayPromise = _startReplay({ userHandoverTimeoutSeconds: 900 });
    const replayStudio = await _spawnedStudio();
    expect((await _readInputFile()).actionParams.userHandoverTimeoutSeconds).toBe(900);
    replayStudio.exit(1, null);
    await replayPromise;

    harness.spawnedChildren = [];
    const generationPromise = _startGeneration({ userHandoverTimeoutSeconds: 120 });
    const generationStudio = await _spawnedStudio();
    expect((await _readInputFile()).actionParams.userHandoverTimeoutSeconds).toBe(120);
    generationStudio.exit(26, null);
    await generationPromise;
  });

  it("names no handover time limit when the caller sets none", async () => {
    const runPromise = _startReplay();
    const studio = await _spawnedStudio();
    expect((await _readInputFile()).actionParams).not.toHaveProperty("userHandoverTimeoutSeconds");
    studio.exit(1, null);
    await runPromise;
  });
});
