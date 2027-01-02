/**
 * Tests for the steps read on a run that has not ended: the latest step from the run's live step trail, its clean
 * frame fetched once per step, the fallback to Studio's runtime folder, the list of running runs, and the post-run
 * view for a run that has ended.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { IRunResult } from "../mcp/local/types/run-result-storage-types.js";

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "run-progress-test-"));
const mcpTempDir = path.join(tempRoot, "temp");

const harness = vi.hoisted(() => ({
  storedRuns: [] as IRunResult[],
  livePids: new Set<number>(),
  trailsByRecordId: new Map<string, unknown>(),
  execute: vi.fn(),
}));

vi.mock("../shared/data-dir.js", () => ({ getDataDir: () => tempRoot }));
vi.mock("../mcp/local/services/mcp-temp-dir.js", () => ({ ensureMcpTempDirAsync: async () => mcpTempDir }));
vi.mock("../shared/auth.js", () => ({ getCallerCredentialsAsync: async () => ({ bearerToken: "token" }) }));
vi.mock("../shared/service-stack/generation-store.js", () => ({ isProcessAlive: (pid: number) => harness.livePids.has(pid) }));
vi.mock("../shared/dashboard-link/index.js", () => ({
  DashboardPage: { ScriptDetails: "script-details" },
  buildDashboardUrl: (target: { projectId: string; testCaseId: string }) =>
    `https://dashboard.test/${target.projectId}/${target.testCaseId}`,
}));
vi.mock("../mcp/e2e/upstream-client.js", () => ({ getPromptServiceClient: () => ({ execute: harness.execute }) }));
vi.mock("../mcp/local/services/run-result-storage-service.js", () => ({
  getRunResultStorageService: () => ({
    listRunResultIds: () => harness.storedRuns.map((storedRun) => storedRun.id),
    listRunResultsModifiedSince: () => harness.storedRuns,
    getRunResult: (runId: string) => harness.storedRuns.find((storedRun) => storedRun.id === runId),
  }),
}));

const { readRunStepsAnswerAsync, renderRunProgressText, RunStepsAnswerKindEnum, RunProgressStatusEnum } = await import(
  "../mcp/local/services/run-view/index.js"
);

const LIVE_PID = 4242;
const DEAD_PID = 4343;
const FRAME_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0x01]);

const buildRun = (overrides: Partial<IRunResult>): IRunResult => ({
  id: "run-aaaa",
  runType: "replay",
  status: "running",
  cloudTestCaseId: "tc-1",
  projectId: "p-1",
  useCaseId: "uc-1",
  localUrl: "http://localhost:3000",
  productionUrl: "https://example.test",
  localExecutionContext: { originalUrl: "http://localhost:3000", productionUrl: "https://example.test", runByUserId: "u" },
  createdAt: "2027-01-01T00:00:00.000Z",
  updatedAt: "2027-01-01T00:00:00.000Z",
  launcherPid: LIVE_PID,
  testCaseTitle: "Sign in and save a draft",
  plannedStepCount: 6,
  cloudWorkflowRunId: "wr-1",
  ...overrides,
});

const buildStep = (stepIndex: number, sequence: number, status: string, failureReason: string | null = null) => ({
  stepIndex: stepIndex,
  sequence: sequence,
  actionDescription: `Action ${stepIndex + 1}`,
  cleanScreenshotUrl: `gs://bucket/runs/wr-1/step-${stepIndex}.jpg`,
  status: status,
  failureReason: failureReason,
});

const setTrail = (recordId: string, steps: unknown[], isRunConcluded = false) => {
  harness.trailsByRecordId.set(recordId, {
    steps: steps,
    latestSequence: steps.length,
    isRunConcluded: isRunConcluded,
    runShortId: "R-1",
  });
};

const storageProxyCalls = () =>
  harness.execute.mock.calls.filter(([upstreamCall]) => (upstreamCall as { path: string }).path === "/v1/protected/storage/proxy");

const writeRuntimeFrames = (runId: string, frameNames: string[]) => {
  const runtimeDir = path.join(tempRoot, "studio-runtime", runId);
  fs.mkdirSync(path.join(runtimeDir, "screenshot"), { recursive: true });
  frameNames.forEach((frameName, frameIndex) => {
    const framePath = path.join(runtimeDir, "screenshot", frameName);
    fs.writeFileSync(framePath, FRAME_BYTES);
    const modifiedAt = new Date(Date.UTC(2027, 0, 1, 0, 0, frameIndex));
    fs.utimesSync(framePath, modifiedAt, modifiedAt);
  });
  fs.writeFileSync(path.join(mcpTempDir, `${runId}_runtime_dir.txt`), `${runtimeDir}\n`);
};

beforeEach(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
  fs.mkdirSync(mcpTempDir, { recursive: true });
  harness.storedRuns = [];
  harness.livePids = new Set([LIVE_PID]);
  harness.trailsByRecordId = new Map();
  harness.execute = vi.fn(async (upstreamCall: { path: string }) => {
    if (upstreamCall.path === "/v1/protected/storage/proxy") {
      return { statusCode: 200, data: Uint8Array.from(FRAME_BYTES).buffer, headers: {} };
    }
    const recordId = upstreamCall.path.split("/")[4];
    const trail = harness.trailsByRecordId.get(recordId);
    if (trail === undefined) throw new Error("Upstream connection error: ECONNREFUSED");
    return { statusCode: 200, data: trail, headers: {} };
  });
});

afterAll(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe("the steps read on a run in progress", () => {
  it("answers the latest step by sequence, steps done out of the replay's total, and a local clean frame", async () => {
    harness.storedRuns = [buildRun({})];
    setTrail("wr-1", [buildStep(0, 1, "PASSED"), buildStep(2, 5, "RUNNING"), buildStep(1, 3, "PASSED")]);

    const answer = await readRunStepsAnswerAsync();

    if (answer.kind !== RunStepsAnswerKindEnum.InProgress) throw new Error(`answered ${answer.kind}`);
    expect(answer.runProgress).toMatchObject({
      runId: "run-aaaa",
      status: RunProgressStatusEnum.Running,
      latestStep: { stepNumber: 3, actionDescription: "Action 3", status: "RUNNING", failureReason: null },
      stepsDoneCount: 2,
      plannedStepCount: 6,
      stepTextUnavailableReason: null,
      dashboardUrl: "https://dashboard.test/p-1/tc-1",
    });
    expect(fs.readFileSync(answer.runProgress.framePath as string)).toEqual(FRAME_BYTES);
    expect(storageProxyCalls()[0][0]).toMatchObject({ body: { resourceUrl: "gs://bucket/runs/wr-1/step-2.jpg" } });
  });

  it("fetches a step's frame once: asking again with no new step fetches nothing", async () => {
    harness.storedRuns = [buildRun({})];
    setTrail("wr-1", [buildStep(0, 1, "RUNNING")]);

    const firstAnswer = await readRunStepsAnswerAsync("run-aaaa");
    setTrail("wr-1", [buildStep(0, 2, "PASSED")]);
    const secondAnswer = await readRunStepsAnswerAsync("run-aaaa");

    expect(storageProxyCalls()).toHaveLength(1);
    if (firstAnswer.kind !== RunStepsAnswerKindEnum.InProgress || secondAnswer.kind !== RunStepsAnswerKindEnum.InProgress) {
      throw new Error("expected in-progress answers");
    }
    expect(secondAnswer.runProgress.framePath).toBe(firstAnswer.runProgress.framePath);
    expect(secondAnswer.runProgress.latestStep?.status).toBe("PASSED");
  });

  it("carries a failed step's reason", async () => {
    harness.storedRuns = [buildRun({})];
    setTrail("wr-1", [buildStep(0, 1, "FAILED", "The Save button is disabled")]);

    const answer = await readRunStepsAnswerAsync("run-a");

    if (answer.kind !== RunStepsAnswerKindEnum.InProgress) throw new Error(`answered ${answer.kind}`);
    expect(answer.runProgress.latestStep).toMatchObject({ status: "FAILED", failureReason: "The Save button is disabled" });
    expect(renderRunProgressText(answer.runProgress)).toContain("step 1 FAILED: Action 1 — The Save button is disabled");
  });

  it("says the run waits for the person, with the handover", async () => {
    harness.storedRuns = [
      buildRun({
        userHandover: { state: "waiting", instruction: "Solve the CAPTCHA", stepNumber: 2, startedAt: "2027-01-01T00:00:00Z" } as never,
      }),
    ];
    setTrail("wr-1", [buildStep(1, 2, "RUNNING")]);

    const answer = await readRunStepsAnswerAsync("run-aaaa");

    if (answer.kind !== RunStepsAnswerKindEnum.InProgress) throw new Error(`answered ${answer.kind}`);
    expect(answer.runProgress.status).toBe(RunProgressStatusEnum.WaitingForPerson);
    expect(answer.runProgress.userHandoverLine).toBe("step 2: Solve the CAPTCHA");
  });

  it("reports a run the server concluded while its launcher still lives as finishing, not as a dead launcher", async () => {
    harness.storedRuns = [buildRun({})];
    setTrail("wr-1", [buildStep(2, 4, "PASSED")], true);

    const answer = await readRunStepsAnswerAsync("run-aaaa");

    if (answer.kind !== RunStepsAnswerKindEnum.InProgress) throw new Error(`answered ${answer.kind}`);
    expect(answer.runProgress.status).toBe(RunProgressStatusEnum.Finishing);
    expect(renderRunProgressText(answer.runProgress)).not.toContain("launching process died");
  });

  it("reports a run whose launcher died as ended without a result, with its latest step", async () => {
    harness.storedRuns = [buildRun({ launcherPid: DEAD_PID })];
    setTrail("wr-1", [buildStep(3, 4, "NOT_FINISHED")], true);

    const answer = await readRunStepsAnswerAsync("run-aaaa");

    if (answer.kind !== RunStepsAnswerKindEnum.InProgress) throw new Error(`answered ${answer.kind}`);
    expect(answer.runProgress.status).toBe(RunProgressStatusEnum.EndedWithoutResult);
    expect(answer.runProgress.latestStep?.stepNumber).toBe(4);
  });
});

describe("the fallback to Studio's runtime folder", () => {
  it("returns the newest session frame and says step text is unavailable because the run has no cloud record", async () => {
    harness.storedRuns = [buildRun({ cloudWorkflowRunId: undefined, dashboardRecordFailure: "You are signed out" })];
    writeRuntimeFrames("run-aaaa", ["a_screenshot.jpg", "c_screenshot.jpg", "b_screenshot.jpg", "b_screenshot.clean.jpg"]);

    const answer = await readRunStepsAnswerAsync("run-aaaa");

    if (answer.kind !== RunStepsAnswerKindEnum.InProgress) throw new Error(`answered ${answer.kind}`);
    expect(answer.runProgress.latestStep).toBeNull();
    expect(path.basename(answer.runProgress.framePath as string)).toBe("b_screenshot.jpg");
    expect(answer.runProgress.stepTextUnavailableReason).toBe(
      "Step text unavailable: the run has no cloud record (You are signed out). Newest frame from Studio's runtime folder, not a clean capture: it may show the action marker.",
    );
    expect(harness.execute).not.toHaveBeenCalled();
  });

  it("falls back when the trail is still empty, as with an older Studio", async () => {
    harness.storedRuns = [buildRun({})];
    setTrail("wr-1", []);
    writeRuntimeFrames("run-aaaa", ["a_screenshot.jpg"]);

    const answer = await readRunStepsAnswerAsync("run-aaaa");

    if (answer.kind !== RunStepsAnswerKindEnum.InProgress) throw new Error(`answered ${answer.kind}`);
    expect(answer.runProgress.stepTextUnavailableReason).toMatch(/^Step text unavailable: the run's cloud record holds no step yet/);
    expect(path.basename(answer.runProgress.framePath as string)).toBe("a_screenshot.jpg");
  });

  it("says why there is no frame when Studio has not named its runtime folder", async () => {
    harness.storedRuns = [buildRun({ cloudWorkflowRunId: undefined })];

    const answer = await readRunStepsAnswerAsync("run-aaaa");

    if (answer.kind !== RunStepsAnswerKindEnum.InProgress) throw new Error(`answered ${answer.kind}`);
    expect(answer.runProgress.framePath).toBeNull();
    expect(answer.runProgress.frameUnavailableReason).toBe("No frame: Studio has not named its runtime folder for this run yet");
  });
});

describe("the steps read with no run named", () => {
  it("returns one line per running run and fetches no frame", async () => {
    harness.storedRuns = [
      buildRun({ id: "run-1111", cloudWorkflowRunId: "wr-a", testCaseTitle: "Checkout" }),
      buildRun({ id: "run-2222", cloudWorkflowRunId: "wr-b", testCaseTitle: "Sign up" }),
      buildRun({ id: "run-3333", launcherPid: DEAD_PID }),
    ];
    setTrail("wr-a", [buildStep(0, 1, "RUNNING")]);
    setTrail("wr-b", [buildStep(4, 9, "PASSED")]);

    const answer = await readRunStepsAnswerAsync();

    if (answer.kind !== RunStepsAnswerKindEnum.RunningRuns) throw new Error(`answered ${answer.kind}`);
    expect(answer.runningRuns).toEqual([
      { runId: "run-1111", testCaseTitle: "Checkout", latestStep: expect.objectContaining({ stepNumber: 1 }) },
      { runId: "run-2222", testCaseTitle: "Sign up", latestStep: expect.objectContaining({ stepNumber: 5 }) },
    ]);
    expect(storageProxyCalls()).toHaveLength(0);
  });

  it("answers the post-run view when no run is in progress", async () => {
    harness.storedRuns = [buildRun({ status: "passed" })];
    const sessionPath = path.join(tempRoot, "sessions", "run-aaaa");
    fs.mkdirSync(sessionPath, { recursive: true });
    fs.writeFileSync(
      path.join(sessionPath, "action-script.json"),
      JSON.stringify({ actionScriptName: "Sign in", steps: [{ operation: { action: "navigate" } }], summaryStep: { briefExplanation: "Passed." } }),
    );

    const answer = await readRunStepsAnswerAsync();

    if (answer.kind !== RunStepsAnswerKindEnum.Ended) throw new Error(`answered ${answer.kind}`);
    expect(answer.runView).toMatchObject({ runId: "run-aaaa", status: "passed", verdict: "Passed." });
    expect(harness.execute).not.toHaveBeenCalled();
  });
});
