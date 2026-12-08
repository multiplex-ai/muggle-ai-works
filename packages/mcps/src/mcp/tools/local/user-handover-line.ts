import type { ToolProgressReporter } from "../../../shared/types.js";
import {
  type IRunUserHandover,
  type RunUserHandoverListener,
  UserHandoverStateEnum,
} from "../../local/services/studio-user-handover-types.js";
import type { IRunResult } from "../../local/types/run-result-storage-types.js";
import { USER_HANDOVER_OUTCOME_LABELS, USER_HANDOVER_WAITING_LABEL } from "./user-handover-line-constants.js";

/**
 * Format the line that says where a handover to the person at the computer stands.
 *
 * @returns The waiting line or the outcome line; empty for an ended handover with no outcome.
 *
 * Output shape: `Waiting for you in the Muggle Test window: Type the code X texted you, then click Resume`, or
 * `Handover at step 3: Resumed after the person acted in the Muggle Test window`
 */
export function formatUserHandoverLine(userHandover: IRunUserHandover): string {
  if (userHandover.state === UserHandoverStateEnum.Waiting) {
    return `${USER_HANDOVER_WAITING_LABEL}: ${userHandover.instruction}`;
  }
  return userHandover.outcome !== undefined
    ? `Handover at step ${userHandover.stepNumber}: ${USER_HANDOVER_OUTCOME_LABELS[userHandover.outcome]}`
    : "";
}

/**
 * Format a stored run's handover line.
 *
 * @returns The line, or an empty string when the run had no handover or ended while Studio still reported a wait,
 * since nobody waits for the person once the run is over.
 */
export function formatRunUserHandoverLine(runResult: Pick<IRunResult, "status" | "userHandover">): string {
  const { userHandover } = runResult;
  if (userHandover === undefined) return "";
  const isRunInProgress = runResult.status === "pending" || runResult.status === "running";
  if (userHandover.state === UserHandoverStateEnum.Waiting && !isRunInProgress) return "";
  return formatUserHandoverLine(userHandover);
}

/**
 * Build the listener that sends the calling host one progress update per handover change: the waiting line when
 * the wait starts, the outcome line when it ends.
 *
 * @returns The listener, or undefined when the call asked for no progress updates.
 */
export function createUserHandoverProgressListener(
  reportProgress: ToolProgressReporter | undefined,
): RunUserHandoverListener | undefined {
  if (reportProgress === undefined) return undefined;
  return (userHandover: IRunUserHandover) => {
    const handoverLine = formatUserHandoverLine(userHandover);
    if (handoverLine !== "") void reportProgress(handoverLine);
  };
}
