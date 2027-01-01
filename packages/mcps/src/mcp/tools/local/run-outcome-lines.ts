import { resolveLlmSourceStatus } from "../../../shared/llm-source/llm-source-service.js";
import { isIosRunResult } from "../../local/services/ios-run-wording.js";
import { StudioVerdict } from "../../local/types/enums.js";
import type { IRunResult } from "../../local/types/run-result-storage-types.js";
import { formatIosRunOutcomeLines } from "./ios-run-outcome-lines.js";
import { formatModelSourceCreditStopLine } from "./model-source-credit-stop-line.js";
import { formatRunCredentialLine } from "./run-credential-line.js";
import { OUT_OF_BALANCE_TOP_UP_LINE } from "./studio-verdict-line-constants.js";
import { formatStudioVerdictLine, resolveStudioVerdictStatus } from "./studio-verdict-line.js";

/**
 * The report lines saying how a stored local run ended and what moves it forward: Studio's verdict, the credentials a
 * run could not sign in with, the top-up on an empty balance, the model-source switch while that balance is Muggle AI
 * credit, and a missing dashboard record.
 *
 * @param storedRunResult - The stored run, or undefined when it cannot be read.
 * @returns The non-empty lines, in report order.
 *
 * Output shape: `["**Studio Verdict:** Insufficient Balance (insufficient_balance)", "**Out of balance:** the wallet ran out of tokens. …"]`
 */
export function formatRunOutcomeLines(storedRunResult: IRunResult | undefined): string[] {
  if (storedRunResult === undefined) {
    return [];
  }
  if (isIosRunResult(storedRunResult)) {
    return formatIosRunOutcomeLines(storedRunResult);
  }
  const { studioReturnedResult } = storedRunResult;
  const isOutOfBalance = resolveStudioVerdictStatus(studioReturnedResult) === StudioVerdict.InsufficientBalance;
  return [
    formatStudioVerdictLine({ studioReturnedResult: studioReturnedResult, runStatus: storedRunResult.status }),
    formatRunCredentialLine(storedRunResult),
    isOutOfBalance ? OUT_OF_BALANCE_TOP_UP_LINE : "",
    // The LLM source is read only for a credit stop: no other run has anything to switch.
    isOutOfBalance
      ? formatModelSourceCreditStopLine({
          studioReturnedResult: studioReturnedResult,
          llmSource: resolveLlmSourceStatus().source,
        })
      : "",
    storedRunResult.dashboardRecordFailure
      ? `**Dashboard:** this run will not appear on the dashboard — its cloud run record could not be created (${storedRunResult.dashboardRecordFailure}).`
      : "",
  ].filter(Boolean);
}
