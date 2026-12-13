import { getRunResultStorageService } from "../run-result-storage-service.js";
import { UserHandoverStateEnum } from "../studio-user-handover-types.js";
import { INPUT_REQUEST_WAIT_WATCH_POLL_MS } from "./input-request-constants.js";

/**
 * Whether a run still waits on the named wait.
 *
 * @param params.runId - The run.
 * @param params.handoverId - The wait.
 * @returns True while the run is in progress and its record shows that wait as waiting.
 */
export function isRunWaitingOn(params: { runId: string; handoverId: string }): boolean {
  const runResult = getRunResultStorageService().getRunResult(params.runId);
  if (runResult === undefined || (runResult.status !== "pending" && runResult.status !== "running")) return false;
  const userHandover = runResult.userHandover;
  return userHandover?.state === UserHandoverStateEnum.Waiting && userHandover.handoverId === params.handoverId;
}

/**
 * Watch the run record and call back once the named wait is over, so a form or page answering it can close.
 *
 * @param params.runId - The run.
 * @param params.handoverId - The wait.
 * @param params.onWaitEnded - Called once, when the wait has ended or the run is over.
 * @returns Stops watching.
 */
export function watchInputRequestWaitEnd(params: {
  runId: string;
  handoverId: string;
  onWaitEnded: () => void;
}): () => void {
  const watchTimer = setInterval(() => {
    if (isRunWaitingOn(params)) return;
    clearInterval(watchTimer);
    params.onWaitEnded();
  }, INPUT_REQUEST_WAIT_WATCH_POLL_MS);
  watchTimer.unref();
  return () => clearInterval(watchTimer);
}
