import { getCallerCredentialsAsync } from "../../../../shared/auth.js";
import { getPromptServiceClient } from "../../../e2e/upstream-client.js";
import { STORAGE_PROXY_PATH, WORKFLOW_RUN_PREFIX } from "../../../e2e/upstream-client-constants.js";
import { LIVE_STEPS_PATH_SEGMENT, RUN_PROGRESS_REQUEST_TIMEOUT_MS } from "./run-view-constants.js";
import type { ILiveStepTrail } from "./run-view-types.js";

/**
 * Read a run's whole live step trail from prompt-service.
 * @param params.cloudWorkflowRunId - The run's cloud record.
 * @param params.correlationId - Correlation id sent with the call.
 * @returns Every step the trail holds, and whether the server concluded the run.
 * @throws GatewayError when the backend refuses or cannot be reached.
 */
export async function readLiveStepTrailAsync(params: {
  cloudWorkflowRunId: string;
  correlationId: string;
}): Promise<ILiveStepTrail> {
  const upstreamResponse = await getPromptServiceClient().execute<ILiveStepTrail>(
    {
      method: "GET",
      path: `${WORKFLOW_RUN_PREFIX}/${encodeURIComponent(params.cloudWorkflowRunId)}/${LIVE_STEPS_PATH_SEGMENT}`,
      queryParams: { afterSequence: 0 },
      timeoutMs: RUN_PROGRESS_REQUEST_TIMEOUT_MS,
    },
    await getCallerCredentialsAsync(),
    params.correlationId,
  );
  return upstreamResponse.data;
}

/**
 * Download a stored file's bytes through prompt-service's storage proxy, which checks project access.
 * @param params.resourceUrl - The file's storage URL.
 * @param params.correlationId - Correlation id sent with the call.
 * @returns The file's bytes.
 * @throws GatewayError when the backend refuses or cannot be reached.
 */
export async function downloadStoredFileAsync(params: { resourceUrl: string; correlationId: string }): Promise<Buffer> {
  const upstreamResponse = await getPromptServiceClient().execute<ArrayBuffer>(
    {
      method: "POST",
      path: STORAGE_PROXY_PATH,
      body: { resourceUrl: params.resourceUrl },
      timeoutMs: RUN_PROGRESS_REQUEST_TIMEOUT_MS,
      isBinaryResponse: true,
    },
    await getCallerCredentialsAsync(),
    params.correlationId,
  );
  return Buffer.from(upstreamResponse.data);
}
