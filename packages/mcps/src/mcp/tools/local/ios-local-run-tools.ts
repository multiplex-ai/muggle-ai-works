/** Local tools that decide where a test runs and run an iOS test on this Mac. */

import { createChildLogger } from "../../../shared/logger.js";
import { runTestPreflight } from "../../../shared/test-preflight/index.js";
import { ExecuteIosRunInputSchema, TestPreflightInputSchema } from "../../local/contracts/index.js";
import { resolveElectronBrowserVisibilityFromPreferences } from "../../local/services/electron-browser-visibility.js";
import { executeIosLocalRun } from "../../local/services/ios-local-run/index.js";
import { LocalRunStatus, type ILocalMcpTool } from "../../local/types/index.js";
import { formatStoredRunReport } from "./run-report.js";
import { EXECUTE_IOS_RUN_TOOL_NAME, TEST_PREFLIGHT_TOOL_NAME } from "./tool-name-constants.js";

export const executeIosRunTool: ILocalMcpTool = {
  name: EXECUTE_IOS_RUN_TOOL_NAME,
  description:
    "Test an iOS app in a simulator on this Mac: Muggle AI Studio opens the app, carries out a plain-language task and judges the result. The app and the result stay on this Mac. Needs a Mac set up with `muggle ios-setup` and a simulator .app from `muggle ios-build`; a refusal names the next step. Ends passed, failed, cancelled or inconclusive. Inconclusive means the app was not judged: it is neither a pass nor an app failure. Pass secrets only as safeRefs; muggle-local-secret-entry-request stores one without showing it to you. Blocks until the run ends.",
  inputSchema: ExecuteIosRunInputSchema,
  execute: async (ctx) => {
    const logger = createChildLogger(ctx.correlationId);
    logger.info(`Executing ${EXECUTE_IOS_RUN_TOOL_NAME}`);

    const { showUi, testCaseId, ...request } = ExecuteIosRunInputSchema.parse(ctx.input);
    try {
      const attempt = await executeIosLocalRun({
        ...request,
        cloudTestCaseId: testCaseId,
        isWindowShown: resolveElectronBrowserVisibilityFromPreferences({ requestedShowUi: showUi }).isBrowserShown,
      });
      if (attempt.refusal !== undefined) {
        return { content: `iOS test not started. ${attempt.refusal}`, isError: true };
      }
      const { runResult } = attempt;
      return {
        content: formatStoredRunReport(runResult),
        isError: runResult.status !== LocalRunStatus.PASSED && runResult.status !== LocalRunStatus.INCONCLUSIVE,
        data: runResult,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error("iOS test not started", { error: errorMessage });
      return { content: `iOS test not started. ${errorMessage}`, isError: true };
    }
  },
};

export const testPreflightTool: ILocalMcpTool = {
  name: TEST_PREFLIGHT_TOOL_NAME,
  description:
    "Before testing a change, decide from the repository whether it is to a web app, an iOS app or both, and where each test runs: on this Mac, on Muggle AI's infrastructure, or after iOS setup. Starts no test and uploads nothing. When it asks for a target or a location, ask the user; never choose for them.",
  inputSchema: TestPreflightInputSchema,
  execute: async (ctx) => {
    createChildLogger(ctx.correlationId).info(`Executing ${TEST_PREFLIGHT_TOOL_NAME}`);
    const input = TestPreflightInputSchema.parse(ctx.input);
    const result = await runTestPreflight({
      repositoryRoot: input.cwd,
      changedFiles: input.changedFiles ?? [],
      namedTarget: input.target,
      locationChoice: input.location,
      isUnattended: input.isUnattended,
    });
    return {
      content: JSON.stringify(result, null, 2),
      isError: false,
      data: result,
    };
  },
};
