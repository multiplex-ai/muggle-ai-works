/**
 * A local run's cloud record: created before Studio starts, kept alive by a heartbeat while it runs, and concluded
 * once it exits, every call best-effort so the run itself never fails on one.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const upstream = vi.hoisted(() => ({ execute: vi.fn() }));

vi.mock("../mcp/e2e/upstream-client.js", () => ({ getPromptServiceClient: () => ({ execute: upstream.execute }) }));

vi.mock("../shared/auth.js", () => ({ getCallerCredentialsAsync: vi.fn(async () => ({ bearerToken: "test-token" })) }));

vi.mock("../shared/logger.js", () => {
  const noop = () => undefined;
  const fakeLogger = { info: noop, warn: noop, error: noop, debug: noop, child: () => fakeLogger };
  return { getLogger: () => fakeLogger, createChildLogger: () => fakeLogger, resetLogger: noop };
});

import {
  buildLocalWorkflowRunConclusion,
  runStudioUnderLocalWorkflowRunAsync,
  startLocalWorkflowRunAsync,
} from "../mcp/local/services/local-workflow-run.js";
import {
  LOCAL_RUN_HEARTBEAT_INTERVAL_MS,
  LOCAL_WORKFLOW_RUN_REQUEST_TIMEOUT_MS,
} from "../mcp/local/services/local-workflow-run-constants.js";
import {
  LocalRunWorkflowTypeEnum,
  LocalWorkflowRunConclusionStatusEnum,
} from "../mcp/local/services/local-workflow-run-types.js";
import type { IStudioExitOutcome } from "../mcp/local/services/local-workflow-run-types.js";
import { RunStopReasonEnum } from "../mcp/local/services/execution-stop-types.js";

const CLOUD_WORKFLOW_RUN_ID = "cloud-run-1";
const CORRELATION_ID = "local-run-1";
const HEARTBEAT_PATH = `/v1/protected/workflowRun/${CLOUD_WORKFLOW_RUN_ID}/heartbeat`;
const CONCLUDE_PATH = `/v1/protected/workflowRun/${CLOUD_WORKFLOW_RUN_ID}/local/conclude`;

const CREATE_REQUEST = {
  projectId: "proj-1",
  testCaseId: "tc-1",
  useCaseId: "uc-1",
  name: "Local Generation Login",
  workflowType: LocalRunWorkflowTypeEnum.TestScriptGeneration,
};

const upstreamCallsTo = (path: string) =>
  upstream.execute.mock.calls.filter(([upstreamCall]) => upstreamCall.path === path).map(([upstreamCall]) => upstreamCall);

/** A Studio run the test ends by hand. */
const createControlledStudioRun = () => {
  let exitStudio: (outcome: IStudioExitOutcome) => void = () => undefined;
  let crashStudio: (error: Error) => void = () => undefined;
  const runStudioAsync = vi.fn(
    () =>
      new Promise<IStudioExitOutcome>((resolve, reject) => {
        exitStudio = resolve;
        crashStudio = reject;
      }),
  );
  return {
    runStudioAsync: runStudioAsync,
    exit: (outcome: IStudioExitOutcome) => exitStudio(outcome),
    crash: (error: Error) => crashStudio(error),
  };
};

beforeEach(() => {
  vi.useFakeTimers();
  upstream.execute.mockReset();
  upstream.execute.mockResolvedValue({ statusCode: 200, data: {}, headers: {} });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("startLocalWorkflowRunAsync", () => {
  it("creates the record with the run's body under the request cap and returns its id", async () => {
    upstream.execute.mockResolvedValueOnce({
      statusCode: 201,
      data: { workflowRunId: CLOUD_WORKFLOW_RUN_ID, shortId: "R-1" },
      headers: {},
    });

    const recordStart = await startLocalWorkflowRunAsync({
      createRequest: CREATE_REQUEST,
      correlationId: CORRELATION_ID,
    });

    expect(recordStart).toEqual({ cloudWorkflowRunId: CLOUD_WORKFLOW_RUN_ID });
    expect(upstream.execute).toHaveBeenCalledWith(
      {
        method: "POST",
        path: "/v1/protected/workflowRun/local",
        body: CREATE_REQUEST,
        timeoutMs: LOCAL_WORKFLOW_RUN_REQUEST_TIMEOUT_MS,
      },
      { bearerToken: "test-token" },
      CORRELATION_ID,
    );
  });

  it("returns why the record could not be created when the backend refuses or cannot be reached", async () => {
    upstream.execute.mockRejectedValueOnce(new Error("Upstream connection error: ECONNREFUSED"));

    await expect(
      startLocalWorkflowRunAsync({ createRequest: CREATE_REQUEST, correlationId: CORRELATION_ID }),
    ).resolves.toEqual({ dashboardRecordFailure: "Upstream connection error: ECONNREFUSED" });
  });

  it("returns why the record could not be created when the response names no run", async () => {
    upstream.execute.mockResolvedValueOnce({ statusCode: 201, data: {}, headers: {} });

    await expect(
      startLocalWorkflowRunAsync({ createRequest: CREATE_REQUEST, correlationId: CORRELATION_ID }),
    ).resolves.toEqual({ dashboardRecordFailure: "The response named no workflowRunId" });
  });
});

describe("buildLocalWorkflowRunConclusion", () => {
  it("cancels a run the MCP stopped, naming why", () => {
    expect(buildLocalWorkflowRunConclusion({ exitCode: 0, stopReason: RunStopReasonEnum.Timeout })).toEqual({
      status: LocalWorkflowRunConclusionStatusEnum.Cancelled,
      error: "Run stopped (timeout) before Studio published its result",
    });
  });

  it("fails any other run, naming Studio's exit code", () => {
    expect(buildLocalWorkflowRunConclusion({ exitCode: 1 })).toEqual({
      status: LocalWorkflowRunConclusionStatusEnum.Failed,
      error: "Studio exited with code 1 before publishing its result",
    });
  });
});

describe("runStudioUnderLocalWorkflowRunAsync", () => {
  it("beats every interval while Studio runs and stops beating once it exits", async () => {
    const studioRun = createControlledStudioRun();
    const runPromise = runStudioUnderLocalWorkflowRunAsync({
      cloudWorkflowRunId: CLOUD_WORKFLOW_RUN_ID,
      correlationId: CORRELATION_ID,
      runStudioAsync: studioRun.runStudioAsync,
    });

    await vi.advanceTimersByTimeAsync(LOCAL_RUN_HEARTBEAT_INTERVAL_MS - 1);
    expect(upstreamCallsTo(HEARTBEAT_PATH)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(upstreamCallsTo(HEARTBEAT_PATH)).toEqual([
      { method: "PUT", path: HEARTBEAT_PATH, timeoutMs: LOCAL_WORKFLOW_RUN_REQUEST_TIMEOUT_MS },
    ]);
    await vi.advanceTimersByTimeAsync(LOCAL_RUN_HEARTBEAT_INTERVAL_MS);
    expect(upstreamCallsTo(HEARTBEAT_PATH)).toHaveLength(2);

    studioRun.exit({ exitCode: 0 });
    await runPromise;
    await vi.advanceTimersByTimeAsync(LOCAL_RUN_HEARTBEAT_INTERVAL_MS * 3);

    expect(upstreamCallsTo(HEARTBEAT_PATH)).toHaveLength(2);
  });

  it("keeps Studio running when a heartbeat fails", async () => {
    upstream.execute.mockRejectedValue(new Error("Upstream connection error: ECONNRESET"));
    const studioRun = createControlledStudioRun();
    const runPromise = runStudioUnderLocalWorkflowRunAsync({
      cloudWorkflowRunId: CLOUD_WORKFLOW_RUN_ID,
      correlationId: CORRELATION_ID,
      runStudioAsync: studioRun.runStudioAsync,
    });

    await vi.advanceTimersByTimeAsync(LOCAL_RUN_HEARTBEAT_INTERVAL_MS * 2);
    studioRun.exit({ exitCode: 0 });

    await expect(runPromise).resolves.toEqual({ exitCode: 0 });
    expect(upstreamCallsTo(HEARTBEAT_PATH)).toHaveLength(2);
  });

  it.each([
    {
      label: "a clean exit",
      outcome: { exitCode: 0 },
      conclusion: { status: "FAILED", error: "Studio exited with code 0 before publishing its result" },
    },
    {
      label: "a failed exit",
      outcome: { exitCode: 1 },
      conclusion: { status: "FAILED", error: "Studio exited with code 1 before publishing its result" },
    },
    {
      label: "a stopped run",
      outcome: { exitCode: 0, stopReason: RunStopReasonEnum.Cancelled },
      conclusion: { status: "CANCELLED", error: "Run stopped (cancelled) before Studio published its result" },
    },
  ])("concludes the record after $label and returns Studio's outcome", async ({ outcome, conclusion }) => {
    const runOutcome = await runStudioUnderLocalWorkflowRunAsync({
      cloudWorkflowRunId: CLOUD_WORKFLOW_RUN_ID,
      correlationId: CORRELATION_ID,
      runStudioAsync: async () => outcome,
    });

    expect(runOutcome).toBe(outcome);
    expect(upstreamCallsTo(CONCLUDE_PATH)).toEqual([
      { method: "POST", path: CONCLUDE_PATH, body: conclusion, timeoutMs: LOCAL_WORKFLOW_RUN_REQUEST_TIMEOUT_MS },
    ]);
  });

  it("concludes the record as failed when Studio could not run, then rethrows", async () => {
    const studioRun = createControlledStudioRun();
    const runPromise = runStudioUnderLocalWorkflowRunAsync({
      cloudWorkflowRunId: CLOUD_WORKFLOW_RUN_ID,
      correlationId: CORRELATION_ID,
      runStudioAsync: studioRun.runStudioAsync,
    });
    const runAssertion = expect(runPromise).rejects.toThrow("Electron execution terminated by signal SIGKILL.");

    studioRun.crash(new Error("Electron execution terminated by signal SIGKILL.\nSTDOUT:\nsecret page text"));
    await runAssertion;
    await vi.advanceTimersByTimeAsync(LOCAL_RUN_HEARTBEAT_INTERVAL_MS * 2);

    expect(upstreamCallsTo(CONCLUDE_PATH)).toEqual([
      {
        method: "POST",
        path: CONCLUDE_PATH,
        body: {
          status: "FAILED",
          error: "Studio failed before publishing its result: Electron execution terminated by signal SIGKILL.",
        },
        timeoutMs: LOCAL_WORKFLOW_RUN_REQUEST_TIMEOUT_MS,
      },
    ]);
    expect(upstreamCallsTo(HEARTBEAT_PATH)).toHaveLength(0);
  });

  it("returns Studio's outcome when the conclusion cannot be sent", async () => {
    upstream.execute.mockRejectedValue(new Error("Request timeout after 10000ms"));

    await expect(
      runStudioUnderLocalWorkflowRunAsync({
        cloudWorkflowRunId: CLOUD_WORKFLOW_RUN_ID,
        correlationId: CORRELATION_ID,
        runStudioAsync: async () => ({ exitCode: 1 }),
      }),
    ).resolves.toEqual({ exitCode: 1 });
  });

  it("just runs Studio when no record was created", async () => {
    const studioRun = createControlledStudioRun();
    const runPromise = runStudioUnderLocalWorkflowRunAsync({
      cloudWorkflowRunId: undefined,
      correlationId: CORRELATION_ID,
      runStudioAsync: studioRun.runStudioAsync,
    });

    await vi.advanceTimersByTimeAsync(LOCAL_RUN_HEARTBEAT_INTERVAL_MS * 3);
    studioRun.exit({ exitCode: 1 });

    await expect(runPromise).resolves.toEqual({ exitCode: 1 });
    expect(upstream.execute).not.toHaveBeenCalled();
  });
});
