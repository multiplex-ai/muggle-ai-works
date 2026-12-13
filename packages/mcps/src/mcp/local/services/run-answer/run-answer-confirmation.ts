import { setTimeout as delay } from "node:timers/promises";

import { getRunResultStorageService } from "../run-result-storage-service.js";
import { type IRunUserHandover, UserHandoverStateEnum } from "../studio-user-handover-types.js";
import { USER_HANDOVER_ANSWER_CONFIRM_POLL_MS } from "./run-answer-constants.js";

/**
 * Wait for Studio to confirm an answer written to the run's answer file: the wait it named ends or gives way to the
 * next one, or the run ends.
 *
 * @param params.runId - The answered run.
 * @param params.handoverId - The wait the answer named.
 * @param params.confirmTimeoutMs - How long to wait for the confirmation.
 * @returns The run's handover record once the wait is over, or null when Studio did not confirm in time.
 */
export async function waitForStudioConfirmationAsync(params: {
  runId: string;
  handoverId: string;
  confirmTimeoutMs: number;
}): Promise<IRunUserHandover | null> {
  const deadline = Date.now() + params.confirmTimeoutMs;
  while (Date.now() < deadline) {
    await delay(USER_HANDOVER_ANSWER_CONFIRM_POLL_MS);
    const runResult = getRunResultStorageService().getRunResult(params.runId);
    const userHandover = runResult?.userHandover;
    const hasWaitEnded =
      userHandover !== undefined &&
      (userHandover.state === UserHandoverStateEnum.Ended || userHandover.handoverId !== params.handoverId);
    if (hasWaitEnded) return userHandover;
    if (runResult !== undefined && runResult.status !== "pending" && runResult.status !== "running") {
      return userHandover ?? null;
    }
  }
  return null;
}
