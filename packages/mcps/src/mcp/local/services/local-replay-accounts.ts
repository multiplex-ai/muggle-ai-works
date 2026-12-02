/**
 * Binds the accounts a local replay signs in as through the prompt-service, the way a cloud replay binds them.
 */

import { getCallerCredentialsAsync } from "../../../shared/auth.js";
import { getLogger } from "../../../shared/logger.js";
import { getPromptServiceClient } from "../../e2e/upstream-client.js";
import { MUGGLE_TEST_PREFIX } from "../../tools/e2e/upstream-route-constants.js";
import type { ILocalReplayAccountsRequest, ILocalReplayAccountsResponse } from "./local-replay-accounts-types.js";

/**
 * Returns the steps a local replay should run: for a test that registers an account from the fresh account set,
 * the recorded steps with that account's secrets swapped for a freshly minted account's, so the replay never signs
 * up an email its recording already registered.
 * @returns The bound steps; the recorded steps when the backend binds nothing or cannot be reached.
 */
export async function bindLocalReplayActionScriptAsync(request: ILocalReplayAccountsRequest): Promise<unknown[]> {
  const logger = getLogger();
  try {
    const upstreamResponse = await getPromptServiceClient().execute<ILocalReplayAccountsResponse>(
      {
        method: "POST",
        path: `${MUGGLE_TEST_PREFIX}/projects/${request.projectId}/test-chaining/test-cases/${request.testCaseId}/local-replay-accounts`,
        body: { testScriptId: request.testScriptId },
      },
      await getCallerCredentialsAsync(),
      request.correlationId,
    );
    const replacedSecretCount = Object.keys(upstreamResponse.data.secretIdReplacements ?? {}).length;
    if (replacedSecretCount === 0) {
      return request.recordedActionScript;
    }
    logger.info("Local replay bound to freshly minted accounts", {
      correlationId: request.correlationId,
      testCaseId: request.testCaseId,
      replacedSecretCount: replacedSecretCount,
    });
    return upstreamResponse.data.actionScriptSteps;
  } catch (error) {
    // An older backend, or a caller without edit access, still replays the recording as it was made.
    logger.warn("Local replay keeps its recorded accounts; binding failed", {
      correlationId: request.correlationId,
      testCaseId: request.testCaseId,
      error: error instanceof Error ? error.message : String(error),
    });
    return request.recordedActionScript;
  }
}
