import { getCallerCredentialsAsync } from "../../../shared/auth.js";
import { getLogger } from "../../../shared/logger.js";
import { getPromptServiceClient } from "../../e2e/upstream-client.js";
import { MUGGLE_TEST_PREFIX } from "../../tools/e2e/upstream-route-constants.js";
import type { IRegeneratesEachRunTestCaseResponse, IRegeneratingTestCase } from "./regenerates-each-run-types.js";

/**
 * Asks the backend whether a test case generates on every run instead of replaying, as one that starts from a
 * fresh account does.
 * @returns The test case to generate, or null when it may replay or the backend cannot say.
 */
export async function findRegeneratingTestCaseAsync({
  testCaseId,
  correlationId,
}: {
  testCaseId: string;
  correlationId: string;
}): Promise<IRegeneratingTestCase | null> {
  try {
    const upstreamResponse = await getPromptServiceClient().execute<IRegeneratesEachRunTestCaseResponse>(
      { method: "GET", path: `${MUGGLE_TEST_PREFIX}/test-cases/${testCaseId}` },
      await getCallerCredentialsAsync(),
      correlationId,
    );
    const testCaseResponse = upstreamResponse.data;
    if (!testCaseResponse.regeneratesEachRunReason) {
      return null;
    }
    return {
      regeneratesEachRunReason: testCaseResponse.regeneratesEachRunReason,
      testCase: {
        id: testCaseResponse.id,
        projectId: testCaseResponse.projectId,
        useCaseId: testCaseResponse.useCaseId,
        title: testCaseResponse.title,
        description: testCaseResponse.description,
        goal: testCaseResponse.goal,
        expectedResult: testCaseResponse.expectedResult,
        precondition: testCaseResponse.precondition,
        url: testCaseResponse.url,
      },
    };
  } catch (error) {
    // Signed out, offline, or an older backend: the replay runs as it always did.
    getLogger().warn("Could not ask whether the test case regenerates each run; replaying", {
      correlationId: correlationId,
      testCaseId: testCaseId,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}
