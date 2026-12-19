import { getCallerCredentialsAsync } from "../../../shared/auth.js";
import { getLogger } from "../../../shared/logger.js";
import type { IUpstreamCall } from "../../e2e/types.js";
import { getPromptServiceClient } from "../../e2e/upstream-client.js";
import { LOCAL_WORKFLOW_RUN_PATH, WORKFLOW_RUN_PREFIX } from "../../e2e/upstream-client-constants.js";
import { LOCAL_RUN_HEARTBEAT_INTERVAL_MS, LOCAL_WORKFLOW_RUN_REQUEST_TIMEOUT_MS } from "./local-workflow-run-constants.js";
import { LocalWorkflowRunConclusionStatusEnum } from "./local-workflow-run-types.js";
import type {
  ILocalWorkflowRunConcludeRequest,
  ILocalWorkflowRunCreateRequest,
  ILocalWorkflowRunCreateResponse,
  ILocalWorkflowRunStart,
  IStudioExitOutcome,
} from "./local-workflow-run-types.js";

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function executeLocalWorkflowRunCallAsync<TResponse>(params: {
  upstreamCall: IUpstreamCall;
  correlationId: string;
}): Promise<TResponse> {
  const upstreamResponse = await getPromptServiceClient().execute<TResponse>(
    params.upstreamCall,
    await getCallerCredentialsAsync(),
    params.correlationId,
  );
  return upstreamResponse.data;
}

/**
 * Creates the `RUNNING` cloud record a local run publishes its live steps to.
 * Best-effort: signed out, offline or refused, the run goes ahead without one, and the reason is returned so the
 * user is told the run will not appear on the dashboard.
 * @param params.createRequest - The record's project, test case, scripts and workflow type.
 * @param params.correlationId - Correlation id sent with the call.
 * @returns The record's workflow run id, or why it could not be created.
 */
export async function startLocalWorkflowRunAsync(params: {
  createRequest: ILocalWorkflowRunCreateRequest;
  correlationId: string;
}): Promise<ILocalWorkflowRunStart> {
  try {
    const createResponse = await executeLocalWorkflowRunCallAsync<ILocalWorkflowRunCreateResponse>({
      upstreamCall: {
        method: "POST",
        path: LOCAL_WORKFLOW_RUN_PATH,
        body: params.createRequest,
        timeoutMs: LOCAL_WORKFLOW_RUN_REQUEST_TIMEOUT_MS,
      },
      correlationId: params.correlationId,
    });
    if (typeof createResponse?.workflowRunId !== "string" || createResponse.workflowRunId === "") {
      throw new Error("The response named no workflowRunId");
    }
    getLogger().info("Created the cloud run record of a local run", {
      correlationId: params.correlationId,
      cloudWorkflowRunId: createResponse.workflowRunId,
      shortId: createResponse.shortId,
    });
    return { cloudWorkflowRunId: createResponse.workflowRunId };
  } catch (error) {
    getLogger().warn("Could not create the cloud run record of a local run; it runs without live steps", {
      correlationId: params.correlationId,
      testCaseId: params.createRequest.testCaseId,
      error: describeError(error),
    });
    return { dashboardRecordFailure: describeError(error).split("\n")[0] };
  }
}

/**
 * Build the conclusion for a local run's cloud record once Studio has exited. The server ignores it when
 * Studio's own publish already concluded the record.
 * @param studioExitOutcome - How Studio ended.
 * @returns `CANCELLED` for a run the MCP stopped, else `FAILED`, each with an error naming why.
 */
export function buildLocalWorkflowRunConclusion(studioExitOutcome: IStudioExitOutcome): ILocalWorkflowRunConcludeRequest {
  if (studioExitOutcome.stopReason !== undefined) {
    return {
      status: LocalWorkflowRunConclusionStatusEnum.Cancelled,
      error: `Run stopped (${studioExitOutcome.stopReason}) before Studio published its result`,
    };
  }
  return {
    status: LocalWorkflowRunConclusionStatusEnum.Failed,
    error: `Studio exited with code ${studioExitOutcome.exitCode} before publishing its result`,
  };
}

function buildStudioFailureConclusion(studioError: unknown): ILocalWorkflowRunConcludeRequest {
  // The spawn and signal errors carry Studio's whole output after the first line; the record keeps only the reason.
  const studioErrorHeadline = describeError(studioError).split("\n")[0];
  return {
    status: LocalWorkflowRunConclusionStatusEnum.Failed,
    error: `Studio failed before publishing its result: ${studioErrorHeadline}`,
  };
}

function startLocalWorkflowRunHeartbeat(params: {
  cloudWorkflowRunId: string;
  correlationId: string;
}): ReturnType<typeof setInterval> {
  const heartbeatTimer = setInterval(() => {
    executeLocalWorkflowRunCallAsync<unknown>({
      upstreamCall: {
        method: "PUT",
        path: `${WORKFLOW_RUN_PREFIX}/${encodeURIComponent(params.cloudWorkflowRunId)}/heartbeat`,
        timeoutMs: LOCAL_WORKFLOW_RUN_REQUEST_TIMEOUT_MS,
      },
      correlationId: params.correlationId,
    }).catch((error: unknown) => {
      // A missed beat costs nothing: the server sweeps a run only after ten silent minutes.
      getLogger().debug("Local run heartbeat failed", {
        correlationId: params.correlationId,
        cloudWorkflowRunId: params.cloudWorkflowRunId,
        error: describeError(error),
      });
    });
  }, LOCAL_RUN_HEARTBEAT_INTERVAL_MS);
  // The heartbeat must never keep the MCP process alive on its own.
  heartbeatTimer.unref?.();
  return heartbeatTimer;
}

async function concludeLocalWorkflowRunAsync(params: {
  cloudWorkflowRunId: string;
  conclusion: ILocalWorkflowRunConcludeRequest;
  correlationId: string;
}): Promise<void> {
  try {
    await executeLocalWorkflowRunCallAsync<unknown>({
      upstreamCall: {
        method: "POST",
        path: `${WORKFLOW_RUN_PREFIX}/${encodeURIComponent(params.cloudWorkflowRunId)}/local/conclude`,
        body: params.conclusion,
        timeoutMs: LOCAL_WORKFLOW_RUN_REQUEST_TIMEOUT_MS,
      },
      correlationId: params.correlationId,
    });
  } catch (error) {
    // The stale-run sweep concludes a record this call could not reach.
    getLogger().warn("Could not conclude the cloud run record of a local run", {
      correlationId: params.correlationId,
      cloudWorkflowRunId: params.cloudWorkflowRunId,
      error: describeError(error),
    });
  }
}

/**
 * Run Studio while keeping its local run's cloud record alive: a heartbeat while it runs, then a conclusion
 * once it exits, so a Studio that never published leaves no record running. Without a record, Studio just runs.
 * @param params.cloudWorkflowRunId - The record from `startLocalWorkflowRunAsync`, or undefined when none was created.
 * @param params.correlationId - Correlation id sent with each call.
 * @param params.runStudioAsync - Spawns Studio and resolves once it has exited.
 * @returns Whatever `runStudioAsync` resolves with.
 * @throws Whatever `runStudioAsync` rejects with, after the record is concluded `FAILED`.
 */
export async function runStudioUnderLocalWorkflowRunAsync<TStudioExitOutcome extends IStudioExitOutcome>(params: {
  cloudWorkflowRunId: string | undefined;
  correlationId: string;
  runStudioAsync: () => Promise<TStudioExitOutcome>;
}): Promise<TStudioExitOutcome> {
  const cloudWorkflowRunId = params.cloudWorkflowRunId;
  if (cloudWorkflowRunId === undefined) {
    return await params.runStudioAsync();
  }

  const heartbeatTimer = startLocalWorkflowRunHeartbeat({
    cloudWorkflowRunId: cloudWorkflowRunId,
    correlationId: params.correlationId,
  });
  let studioExitOutcome: TStudioExitOutcome;
  try {
    studioExitOutcome = await params.runStudioAsync();
  } catch (studioError) {
    clearInterval(heartbeatTimer);
    await concludeLocalWorkflowRunAsync({
      cloudWorkflowRunId: cloudWorkflowRunId,
      conclusion: buildStudioFailureConclusion(studioError),
      correlationId: params.correlationId,
    });
    throw studioError;
  }
  clearInterval(heartbeatTimer);
  await concludeLocalWorkflowRunAsync({
    cloudWorkflowRunId: cloudWorkflowRunId,
    conclusion: buildLocalWorkflowRunConclusion(studioExitOutcome),
    correlationId: params.correlationId,
  });
  return studioExitOutcome;
}
