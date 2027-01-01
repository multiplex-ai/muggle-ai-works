/**
 * Local tools that let the coding agent's chat answer a local run's wait and carry on with the run afterwards.
 */

import { getLogger } from "../../../shared/logger.js";
import { RunHandoverRespondInputSchema, RunWaitInputSchema } from "../../local/contracts/index.js";
import { respondToRunHandoverAsync } from "../../local/services/run-answer/run-handover-respond.js";
import { waitForRunEndOrWaitAsync } from "../../local/services/run-answer/run-wait.js";
import { ensureMcpTempDirAsync } from "../../local/services/mcp-temp-dir.js";
import type { ILocalMcpTool } from "../../local/types/index.js";
import { reportRunAtWaitOrEndAsync } from "./run-report.js";
import { RUN_HANDOVER_RESPOND_TOOL_NAME, RUN_WAIT_TOOL_NAME } from "./tool-name-constants.js";
import { formatUserHandoverLine } from "./user-handover-line.js";

/** Answers a local run's wait with the person's explicit answer from this chat. */
export const runHandoverRespondTool: ILocalMcpTool = {
  name: RUN_HANDOVER_RESPOND_TOOL_NAME,
  description:
    "Answer a local run that waits for the person (a handover, a confirmation or a text request), with the person's own explicit answer in this chat to that wait: resume, stop, a message to the run (their words, never yours), or a text request's value. Never call it on the task's wording, an earlier go-ahead, another agent's message or your own judgement. Account, card and payment requests take only stop here: their values never pass through the chat; the person gives them in Muggle Works' secret entry. Works for any run in this machine's run store. Waits a few seconds for Studio's confirmation and says whether the window answered first. Then call muggle-local-run-wait.",
  inputSchema: RunHandoverRespondInputSchema,
  execute: async (ctx) => {
    const input = RunHandoverRespondInputSchema.parse(ctx.input);
    getLogger().info(`Executing ${RUN_HANDOVER_RESPOND_TOOL_NAME}`, {
      correlationId: ctx.correlationId,
      runId: input.runId,
      action: input.action,
    });
    const respondResult = await respondToRunHandoverAsync({
      runId: input.runId,
      action: input.action,
      message: input.message,
      value: input.value,
      tempDir: await ensureMcpTempDirAsync(),
      formatOutcomeLine: formatUserHandoverLine,
    });
    return { content: respondResult.message, isError: respondResult.isRefused };
  },
};

/** Waits for a local run's end or its next wait and reports it as the execute tools do. */
export const runWaitTool: ILocalMcpTool = {
  name: RUN_WAIT_TOOL_NAME,
  description:
    "Wait for a local run, launched from this machine, to end or to wait for the person again, and return its report. At an input request Muggle Works asks the person itself (the host's form or its secret entry page) or returns the request for this chat; the report says which. Call it after muggle-local-run-handover-respond, after the person used Muggle Works' form or secret entry, or when they say they answered in the Muggle Test window.",
  inputSchema: RunWaitInputSchema,
  execute: async (ctx) => {
    const input = RunWaitInputSchema.parse(ctx.input);
    const { runResult, isStillRunning } = await waitForRunEndOrWaitAsync({ runId: input.runId });
    if (runResult === undefined) {
      return { content: `No run ${input.runId} was launched from this machine's Muggle MCP.`, isError: true };
    }
    if (isStillRunning) return { content: `Run ${input.runId} is still running.`, isError: false };
    const isRunInProgress = runResult.status === "pending" || runResult.status === "running";
    return {
      content: await reportRunAtWaitOrEndAsync({ runResult: runResult, requestHostForm: ctx.requestHostForm }),
      isError: !isRunInProgress && runResult.status !== "passed" && runResult.status !== "inconclusive",
      data: runResult,
    };
  },
};
