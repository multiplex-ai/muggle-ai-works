import { describeStoppedRun } from "./execution-stop.js";
import type { RunStopReasonEnum } from "./execution-stop-types.js";
import {
  RUNNER_FAILURE_NEXT_STEP,
  STUDIO_EARLY_CLEAN_EXIT_MESSAGE,
  STUDIO_VERDICT_EXIT_CODE,
  STUDIO_VERDICT_EXIT_MESSAGE,
} from "./runner-exit-message-constants.js";

/**
 * The error message stored for a Studio run that failed or was stopped: the classified cause, where its logs are,
 * and the next step when the cause is unexplained. Studio's raw output stays in the log files.
 *
 * @param params.exitCode - Studio's exit code.
 * @param params.stopReason - Why the MCP stopped the run, when it did.
 * @param params.timeoutMs - The run's time limit.
 * @param params.logsDir - The run's directory holding `stdout.log` and `stderr.log`.
 * @returns The message; its first line is the headline.
 *
 * Output shape: `"Studio stopped unexpectedly (exit code 1).\nStudio logs: /home/u/.muggle-ai/sessions/run-1 (stdout.log, stderr.log)\nRun again. If it stops …"`
 */
export function describeRunnerExit(params: {
  exitCode: number;
  stopReason?: RunStopReasonEnum;
  timeoutMs: number;
  logsDir: string;
}): string {
  const logsLine = `Studio logs: ${params.logsDir} (stdout.log, stderr.log)`;
  if (params.stopReason !== undefined) {
    return `${describeStoppedRun({ reason: params.stopReason, timeoutMs: params.timeoutMs })}\n${logsLine}`;
  }
  if (params.exitCode === 0) {
    return `${STUDIO_EARLY_CLEAN_EXIT_MESSAGE}\n${logsLine}`;
  }
  if (params.exitCode === STUDIO_VERDICT_EXIT_CODE) {
    return `${STUDIO_VERDICT_EXIT_MESSAGE}\n${logsLine}`;
  }
  return `Studio stopped unexpectedly (exit code ${params.exitCode}).\n${logsLine}\n${RUNNER_FAILURE_NEXT_STEP}`;
}
