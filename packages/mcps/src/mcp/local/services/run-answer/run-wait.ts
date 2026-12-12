import { setTimeout as delay } from "node:timers/promises";

import { getRunResultStorageService } from "../run-result-storage-service.js";
import { UserHandoverStateEnum } from "../studio-user-handover-types.js";
import type { IRunResult } from "../../types/run-result-storage-types.js";
import { RUN_WAIT_MAX_MS, RUN_WAIT_POLL_MS } from "./run-answer-constants.js";

/**
 * Wait for a local run's end or its next wait, reading the machine's run store, so any coding session on this machine
 * can carry on with a run another call launched.
 *
 * @param params.runId - The run.
 * @param params.maxWaitMs - How long to wait; the tool's own limit when absent.
 * @returns The run record once the run ended or waits, the last record read when the wait ran out, or undefined when
 * this machine has no such run.
 */
export async function waitForRunEndOrWaitAsync(params: {
  runId: string;
  maxWaitMs?: number;
}): Promise<{ runResult: IRunResult | undefined; isStillRunning: boolean }> {
  const deadline = Date.now() + (params.maxWaitMs ?? RUN_WAIT_MAX_MS);
  let runResult = getRunResultStorageService().getRunResult(params.runId);
  while (runResult !== undefined) {
    const isRunInProgress = runResult.status === "pending" || runResult.status === "running";
    if (!isRunInProgress || runResult.userHandover?.state === UserHandoverStateEnum.Waiting) {
      return { runResult: runResult, isStillRunning: false };
    }
    if (Date.now() >= deadline) return { runResult: runResult, isStillRunning: true };
    await delay(RUN_WAIT_POLL_MS);
    runResult = getRunResultStorageService().getRunResult(params.runId);
  }
  return { runResult: undefined, isStillRunning: false };
}
