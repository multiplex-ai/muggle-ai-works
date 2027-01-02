import * as fs from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

const execute = vi.fn();

vi.mock("../shared/logger.js", () => {
  const noop = () => undefined;
  const fakeLogger = { info: noop, warn: noop, error: noop, debug: noop, verbose: noop, silly: noop, child: () => fakeLogger };
  return { getLogger: () => fakeLogger, createChildLogger: () => fakeLogger, resetLogger: noop };
});

vi.mock("../mcp/e2e/upstream-client.js", () => ({ getPromptServiceClient: () => ({ execute: execute }) }));

import { GatewayError, McpErrorCode, type IUpstreamCall } from "../mcp/e2e/types.js";
import { buildIosRunUploadBody, publishIosRunAsync } from "../mcp/tools/e2e/ios-run-publish.js";
import type { IIosRunSource } from "../mcp/tools/e2e/ios-run-publish-types.js";
import type { IRawIosRunView, IRawIosStepEvent } from "../mcp/tools/e2e/ios-run-transform-types.js";
import { IosRunStatusEnum, IosRunVerdictEnum } from "../mcp/e2e/contracts/ios-pool-types.js";

const PROJECT_ID = "5365f324-5c5f-4adf-b702-11f457b29b04";
const RUN_ID = "0b7f375c-c631-4a4b-aeb1-8de8bd167018";
const tapMarker = { x: 0.51538461538462, y: 0.22847551342812 };

/** NTC1 of the live-run wave as the pool recorded it: three taps and the closing declaration. */
const ntc1Steps: IRawIosStepEvent[] = [
  { stepIndex: 0, sequence: 1, actionName: "tap", outcome: "success", tapMarker: tapMarker, description: "First tap on the Tap Me button; counter currently reads 0.", screenshotDigest: "d1" },
  { stepIndex: 1, sequence: 2, actionName: "tap", outcome: "success", tapMarker: tapMarker, description: "Counter reads 1 after first tap. Need second tap.", screenshotDigest: "d2" },
  { stepIndex: 2, sequence: 3, actionName: "tap", outcome: "success", tapMarker: tapMarker, description: "Counter reads 2. One more tap needed to reach 3.", screenshotDigest: "d3" },
  { stepIndex: 3, sequence: 4, actionName: "declare:goalAchieved", outcome: "success", description: "The counter now reads 'Taps: 3' after three taps, confirming the goal.", screenshotDigest: "d3" },
];

const ntc1Run: IRawIosRunView = {
  record: {
    runId: RUN_ID,
    createdAtMs: 1000,
    request: { projectId: PROJECT_ID, artifactDigest: "9fa2", deviceType: "iPhone-16", task: "Tap Me three times", useCaseId: "uc-1", testCaseId: "tc-1" },
  },
  state: { status: IosRunStatusEnum.Completed, statusUpdatedAtMs: 5000 },
  result: { verdict: IosRunVerdictEnum.Passed, summary: "Goal achieved (4 steps).", evidence: "The counter displays 'Taps: 3'.", stepCount: 4 },
};

const sourceOf = (runView: IRawIosRunView, missingDigests: string[] = []): IIosRunSource => ({
  readRunAsync: async () => runView,
  readStepsAsync: async () => ntc1Steps,
  readScreenshotAsync: async (screenshotDigest) => (missingDigests.includes(screenshotDigest) ? null : Buffer.from(`jpeg-${screenshotDigest}`)),
});

const storedUrlOf = (digest: string): string => `gs://bucket/projects/${PROJECT_ID}/shots/${digest}.jpg`;

describe("publishIosRunAsync", () => {
  beforeEach(() => {
    execute.mockReset();
    execute.mockImplementation(async (call: IUpstreamCall) => {
      if (call.fileBody) {
        const storedBytes = fs.readFileSync(call.fileBody.filePath, "utf-8");
        return { statusCode: 200, data: { screenshotUrl: storedUrlOf(storedBytes.replace("jpeg-", "")) }, headers: {} };
      }
      return { statusCode: 200, data: { viewUrl: "https://dashboard.test/run", actionScriptId: "as-1", workflowRunId: RUN_ID }, headers: {} };
    });
  });

  it("stores each distinct screenshot once, then publishes through the action-script upload", async () => {
    const published = await publishIosRunAsync({
      runId: RUN_ID,
      source: sourceOf(ntc1Run),
      credentials: { bearerToken: "t" },
      correlationId: "c",
      nowMs: 9000,
    });

    const screenshotCalls = execute.mock.calls.map(([call]) => call as IUpstreamCall).filter((call) => call.fileBody);
    expect(screenshotCalls).toHaveLength(3);
    expect(screenshotCalls[0].path).toBe(`/v1/protected/muggle-test/projects/${PROJECT_ID}/runs/${RUN_ID}/screenshots`);
    expect(screenshotCalls[0].fileBody?.contentType).toBe("image/jpeg");
    const uploadCall = execute.mock.calls.at(-1)![0] as IUpstreamCall;
    expect(uploadCall.path).toBe("/v1/protected/muggle-test/action-script/upload");
    expect(uploadCall.body).toMatchObject({ platform: "ios", sourceRunId: RUN_ID, useCaseId: "uc-1", testCaseId: "tc-1" });
    expect(published).toEqual({
      runId: RUN_ID,
      viewUrl: "https://dashboard.test/run",
      actionScriptId: "as-1",
      workflowRunId: RUN_ID,
      storedScreenshotCount: 3,
      missingScreenshotDigests: [],
    });
  });

  it("publishes a step whose screenshot the stack no longer holds without one, and names it", async () => {
    const published = await publishIosRunAsync({
      runId: RUN_ID,
      source: sourceOf(ntc1Run, ["d2"]),
      credentials: { bearerToken: "t" },
      correlationId: "c",
      nowMs: 9000,
    });

    expect(published.missingScreenshotDigests).toEqual(["d2"]);
    const uploadBody = (execute.mock.calls.at(-1)![0] as IUpstreamCall).body as { actionScript: Array<{ operation: { screenshotUrl?: string } }> };
    expect(uploadBody.actionScript[2].operation.screenshotUrl).toBeUndefined();
  });

  it("refuses a run that has not finished", async () => {
    const runningRun = { ...ntc1Run, state: { status: IosRunStatusEnum.Running } };

    await expect(
      publishIosRunAsync({ runId: RUN_ID, source: sourceOf(runningRun), credentials: {}, correlationId: "c", nowMs: 1 }),
    ).rejects.toBeInstanceOf(GatewayError);
    expect(execute).not.toHaveBeenCalled();
  });

  it("refuses a task-only run until it is given the test case it belongs to", async () => {
    const taskOnlyRun = { ...ntc1Run, record: { ...ntc1Run.record, request: { ...ntc1Run.record!.request, useCaseId: undefined, testCaseId: undefined } } };

    await expect(
      publishIosRunAsync({ runId: RUN_ID, source: sourceOf(taskOnlyRun), credentials: {}, correlationId: "c", nowMs: 1 }),
    ).rejects.toMatchObject({ code: McpErrorCode.INVALID_ARGUMENT });

    await publishIosRunAsync({
      runId: RUN_ID,
      source: sourceOf(taskOnlyRun),
      useCaseId: "uc-9",
      testCaseId: "tc-9",
      credentials: {},
      correlationId: "c",
      nowMs: 1,
    });
    expect((execute.mock.calls.at(-1)![0] as IUpstreamCall).body).toMatchObject({ useCaseId: "uc-9", testCaseId: "tc-9" });
  });
});

describe("buildIosRunUploadBody", () => {
  const screenshotUrlByDigest = new Map([["d1", storedUrlOf("d1")], ["d2", storedUrlOf("d2")], ["d3", storedUrlOf("d3")]]);
  const uploadBody = buildIosRunUploadBody({
    runView: ntc1Run,
    stepEvents: ntc1Steps,
    screenshotUrlByDigest: screenshotUrlByDigest,
    useCaseId: "uc-1",
    testCaseId: "tc-1",
    nowMs: 9000,
  }) as {
    actionScript: Array<{ briefExplanation: string; operation: { screenshotUrl?: string; tapPoint?: unknown }; comment?: string }>;
    summaryStep: { operation: { screenshotUrl?: string }; structuredSummary: { status: string; summaryHeadline: string } };
  };

  it("gives each step the screen it acted on, the frame the previous step ended on, as a web step stores it", () => {
    expect(uploadBody.actionScript.map((step) => step.operation.screenshotUrl)).toEqual([
      undefined,
      storedUrlOf("d1"),
      storedUrlOf("d2"),
      storedUrlOf("d3"),
    ]);
    expect(uploadBody.summaryStep.operation.screenshotUrl).toBe(storedUrlOf("d3"));
  });

  it("keeps each step's reasoning, outcome and tap point", () => {
    expect(uploadBody.actionScript[0].briefExplanation).toBe("First tap on the Tap Me button; counter currently reads 0.");
    expect(uploadBody.actionScript[0].comment).toBe("Outcome: success");
    expect(uploadBody.actionScript[0].operation.tapPoint).toEqual(tapMarker);
    expect(uploadBody.actionScript[3].operation.tapPoint).toBeUndefined();
  });

  it("closes the run with the verdict a web run's summary step carries", () => {
    expect(uploadBody.summaryStep.structuredSummary).toMatchObject({ status: "success", summaryHeadline: "The counter displays 'Taps: 3'." });
  });
});
