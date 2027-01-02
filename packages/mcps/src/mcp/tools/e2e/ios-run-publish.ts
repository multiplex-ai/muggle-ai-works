/**
 * Publishes a finished iOS run through the step every local run publishes through: its step screenshots go to
 * the run screenshot store, then the run goes to the action-script upload as the run record web runs share, with
 * the app build and device in place of a URL.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { FINISHED_IOS_RUN_STATUSES } from "../../e2e/contracts/ios-pool-constants.js";
import { IosRunVerdictEnum } from "../../e2e/contracts/ios-pool-types.js";
import { GatewayError, McpErrorCode, type ICallerCredentials } from "../../e2e/types.js";
import { getPromptServiceClient } from "../../e2e/upstream-client.js";
import {
  IOS_RUN_PLATFORM,
  IOS_RUN_PUBLISH_TEMP_PREFIX,
  PUBLISHED_RUN_SUMMARY_ACTION,
  PUBLISHED_RUN_VERDICT_COMMENT_PREFIX,
  PUBLISHED_STEP_OUTCOME_COMMENT_PREFIX,
  RUN_SCREENSHOT_CONTENT_TYPE,
  RUN_SUMMARY_STATUS_BY_IOS_VERDICT,
} from "./ios-run-publish-constants.js";
import type {
  IActionScriptUploadResponse,
  IIosRunPublishResult,
  IIosRunSource,
  IPublishedActionStep,
  IPublishedSummaryStep,
} from "./ios-run-publish-types.js";
import type { IRawIosRunView, IRawIosStepEvent, IRawIosStepsEnvelope } from "./ios-run-transform-types.js";
import { ACTION_SCRIPT_UPLOAD_PATH, IOS_POOL_PREFIX, MUGGLE_TEST_PREFIX } from "./upstream-route-constants.js";

/** A step with no element fields, which a device step never names. */
function publishedStep (
  stepEvent: IRawIosStepEvent,
  screenshotUrl: string | undefined,
): IPublishedActionStep {
  return {
    briefExplanation: stepEvent.description ?? stepEvent.actionName ?? "",
    operation: {
      action: stepEvent.actionName ?? "",
      elementId: "",
      elementText: "",
      scrollTo: "",
      screenshot: "",
      label: "",
      ...(screenshotUrl && { screenshotUrl: screenshotUrl }),
      ...(stepEvent.tapMarker && { tapPoint: { x: stepEvent.tapMarker.x, y: stepEvent.tapMarker.y } }),
    },
    ...(stepEvent.outcome && { comment: `${PUBLISHED_STEP_OUTCOME_COMMENT_PREFIX}${stepEvent.outcome}` }),
  };
}

function publishedSummaryStep (
  runResult: NonNullable<IRawIosRunView["result"]>,
  finalScreenshotUrl: string | undefined,
): IPublishedSummaryStep | null {
  if (!runResult.verdict || !runResult.summary) {
    return null;
  }
  return {
    briefExplanation: runResult.summary,
    operation: {
      action: PUBLISHED_RUN_SUMMARY_ACTION,
      elementId: "",
      elementText: "",
      scrollTo: "",
      screenshot: "",
      label: "",
      ...(finalScreenshotUrl && { screenshotUrl: finalScreenshotUrl }),
    },
    comment: `${PUBLISHED_RUN_VERDICT_COMMENT_PREFIX}${runResult.summary}`,
    isSummaryStep: true,
    structuredSummary: {
      summaryHeadline: runResult.evidence ?? runResult.summary,
      status: RUN_SUMMARY_STATUS_BY_IOS_VERDICT[runResult.verdict],
      keyFindings: [],
      nextActions: [],
      confidence: 1,
    },
  };
}

/**
 * The action-script upload body of a finished iOS run, in the pool's sequence order. A web step stores the screen
 * it acted on, and the pool captures the screen a step ended on, so each step takes the previous step's frame, the
 * first has none, and the last frame closes the run on its summary step.
 *
 * Output shape: `{ projectId, useCaseId, testCaseId, runType: "generation", platform: "ios", appTarget, sourceRunId, actionScript, summaryStep, status, ... }`
 */
export function buildIosRunUploadBody (params: {
  runView: IRawIosRunView;
  stepEvents: readonly IRawIosStepEvent[];
  screenshotUrlByDigest: ReadonlyMap<string, string>;
  useCaseId: string;
  testCaseId: string;
  nowMs: number;
}): Record<string, unknown> {
  const runRecord = params.runView.record;
  const runRequest = runRecord?.request;
  if (!runRecord?.runId || !runRequest?.projectId || !runRequest.artifactDigest || !runRequest.deviceType) {
    throw new GatewayError({
      code: McpErrorCode.UPSTREAM_ERROR,
      message: "The iOS run carries no id, project, build or device to publish it under.",
    });
  }
  const orderedStepEvents = [...params.stepEvents].sort(
    (left, right) => (left.sequence ?? left.stepIndex) - (right.sequence ?? right.stepIndex),
  );
  const endingScreenshotUrls = orderedStepEvents.map((stepEvent) =>
    stepEvent.screenshotDigest ? params.screenshotUrlByDigest.get(stepEvent.screenshotDigest) : undefined);
  const actionSteps = orderedStepEvents.map((stepEvent, stepPosition) =>
    publishedStep(stepEvent, stepPosition === 0 ? undefined : endingScreenshotUrls[stepPosition - 1]));
  const finalScreenshotUrl = [...endingScreenshotUrls].reverse().find(Boolean);
  const runResult = params.runView.result ?? null;
  const summaryStep = runResult ? publishedSummaryStep(runResult, finalScreenshotUrl) : null;
  const isPassed = runResult?.verdict === IosRunVerdictEnum.Passed;
  const completedAtMs = params.runView.state?.statusUpdatedAtMs ?? params.nowMs;
  const errorMessage = isPassed ? undefined : (runResult?.summary ?? params.runView.state?.status);

  return {
    projectId: runRequest.projectId,
    useCaseId: params.useCaseId,
    testCaseId: params.testCaseId,
    runType: "generation",
    runEnvironmentType: "local",
    productionUrl: "",
    platform: IOS_RUN_PLATFORM,
    appTarget: {
      artifactDigest: runRequest.artifactDigest,
      deviceType: runRequest.deviceType,
      ...(runRequest.bundleId && { bundleId: runRequest.bundleId }),
    },
    sourceRunId: runRecord.runId,
    executionContext: {
      originalUrl: "",
      productionUrl: "",
      runByUserId: "",
      localExecutionCompletedAt: completedAtMs,
      uploadedAt: params.nowMs,
    },
    actionScript: actionSteps,
    ...(summaryStep && { summaryStep: summaryStep }),
    status: isPassed ? "passed" : "failed",
    executionTimeMs: Math.max(0, completedAtMs - (runRecord.createdAtMs ?? completedAtMs)),
    ...(errorMessage && { errorMessage: errorMessage }),
  };
}

/**
 * Reads a finished iOS run from the relay this MCP is configured for — the stack that ran it.
 */
export function createRelayIosRunSource (params: {
  runId: string;
  credentials: ICallerCredentials;
  correlationId: string;
}): IIosRunSource {
  const client = getPromptServiceClient();
  const runPath = `${IOS_POOL_PREFIX}/runs/${encodeURIComponent(params.runId)}`;
  return {
    readRunAsync: async () => {
      const response = await client.execute<{ run?: IRawIosRunView }>(
        { method: "GET", path: runPath }, params.credentials, params.correlationId);
      return response.data.run ?? {};
    },
    readStepsAsync: async () => {
      const response = await client.execute<IRawIosStepsEnvelope>(
        { method: "GET", path: `${runPath}/steps` }, params.credentials, params.correlationId);
      return response.data.events ?? [];
    },
    readScreenshotAsync: async (screenshotDigest) => {
      try {
        const response = await client.execute<ArrayBuffer>(
          { method: "GET", path: `${runPath}/screenshots/${encodeURIComponent(screenshotDigest)}`, isBinaryResponse: true },
          params.credentials,
          params.correlationId,
        );
        return Buffer.from(response.data);
      } catch (error) {
        if (error instanceof GatewayError && error.code === McpErrorCode.NOT_FOUND) {
          return null;
        }
        throw error;
      }
    },
  };
}

/** Sends one screenshot to the run screenshot store; returns the stored `gs://` URI. */
async function storeScreenshotAsync (params: {
  projectId: string;
  runId: string;
  jpeg: Buffer;
  temporaryDirectory: string;
  credentials: ICallerCredentials;
  correlationId: string;
}): Promise<string> {
  const screenshotPath = path.join(params.temporaryDirectory, `${fs.readdirSync(params.temporaryDirectory).length}.jpg`);
  fs.writeFileSync(screenshotPath, params.jpeg);
  const response = await getPromptServiceClient().execute<{ screenshotUrl: string }>(
    {
      method: "POST",
      path: `${MUGGLE_TEST_PREFIX}/projects/${encodeURIComponent(params.projectId)}/runs/${encodeURIComponent(params.runId)}/screenshots`,
      fileBody: { filePath: screenshotPath, contentType: RUN_SCREENSHOT_CONTENT_TYPE, sizeBytes: params.jpeg.length },
    },
    params.credentials,
    params.correlationId,
  );
  return response.data.screenshotUrl;
}

/**
 * Publishes a finished iOS run: its step screenshots to the run screenshot store, then the run to the action-script
 * upload. A run already published returns its existing record.
 *
 * @throws GatewayError when the run has not finished, names no test case, or the backend refuses a write.
 */
export async function publishIosRunAsync (params: {
  runId: string;
  source: IIosRunSource;
  useCaseId?: string;
  testCaseId?: string;
  credentials: ICallerCredentials;
  correlationId: string;
  nowMs: number;
}): Promise<IIosRunPublishResult> {
  const runView = await params.source.readRunAsync();
  const runRequest = runView.record?.request;
  const projectId = runRequest?.projectId;
  const testCaseId = params.testCaseId ?? runRequest?.testCaseId;
  const useCaseId = params.useCaseId ?? runRequest?.useCaseId;
  if (!projectId) {
    throw new GatewayError({ code: McpErrorCode.UPSTREAM_ERROR, message: `iOS run ${params.runId} names no project.` });
  }
  const runStatus = runView.state?.status;
  if (!runStatus || !FINISHED_IOS_RUN_STATUSES.includes(runStatus)) {
    throw new GatewayError({
      code: McpErrorCode.INVALID_ARGUMENT,
      message: `iOS run ${params.runId} has not finished (${runStatus ?? "no status"}); publish it once muggle-remote-ios-run-get reports isFinished.`,
    });
  }
  if (!testCaseId || !useCaseId) {
    throw new GatewayError({
      code: McpErrorCode.INVALID_ARGUMENT,
      message: `iOS run ${params.runId} is filed under a test case like a web run: pass useCaseId and testCaseId.`,
    });
  }
  const stepEvents = await params.source.readStepsAsync();
  const digests = [...new Set(stepEvents.flatMap((stepEvent) => (stepEvent.screenshotDigest ? [stepEvent.screenshotDigest] : [])))];
  const screenshotUrlByDigest = new Map<string, string>();
  const missingScreenshotDigests: string[] = [];
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), IOS_RUN_PUBLISH_TEMP_PREFIX));
  try {
    for (const screenshotDigest of digests) {
      const jpeg = await params.source.readScreenshotAsync(screenshotDigest);
      if (!jpeg) {
        missingScreenshotDigests.push(screenshotDigest);
        continue;
      }
      screenshotUrlByDigest.set(screenshotDigest, await storeScreenshotAsync({
        projectId: projectId,
        runId: params.runId,
        jpeg: jpeg,
        temporaryDirectory: temporaryDirectory,
        credentials: params.credentials,
        correlationId: params.correlationId,
      }));
    }
  } finally {
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
  const uploadBody = buildIosRunUploadBody({
    runView: runView,
    stepEvents: stepEvents,
    screenshotUrlByDigest: screenshotUrlByDigest,
    useCaseId: useCaseId,
    testCaseId: testCaseId,
    nowMs: params.nowMs,
  });
  const uploadResponse = await getPromptServiceClient().execute<IActionScriptUploadResponse>(
    { method: "POST", path: ACTION_SCRIPT_UPLOAD_PATH, body: uploadBody },
    params.credentials,
    params.correlationId,
  );
  return {
    runId: params.runId,
    viewUrl: uploadResponse.data.viewUrl,
    actionScriptId: uploadResponse.data.actionScriptId,
    workflowRunId: uploadResponse.data.workflowRunId,
    storedScreenshotCount: screenshotUrlByDigest.size,
    missingScreenshotDigests: missingScreenshotDigests,
  };
}
