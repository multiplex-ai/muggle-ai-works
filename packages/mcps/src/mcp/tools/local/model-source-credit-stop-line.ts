import { StudioVerdict } from "../../local/types/enums.js";
import { LlmSource } from "../../../shared/llm-source/llm-source-types.js";
import { MODEL_SOURCE_CREDIT_STOP_LINE } from "./studio-verdict-line-constants.js";
import { resolveStudioVerdictStatus } from "./studio-verdict-line.js";

/**
 * Format the line pointing at the model-source skill on a run that stopped for credit.
 *
 * Shown only while the source is still Muggle AI credit: a user who already switched away has
 * nothing to act on.
 *
 * @param params.studioReturnedResult - The stored run's `studioReturnedResult`, of any shape.
 * @param params.llmSource - The LLM source in effect now.
 * @returns The line, or an empty string when the run did not stop for credit or the source is the user's own.
 */
export function formatModelSourceCreditStopLine(params: {
  studioReturnedResult: unknown;
  llmSource: LlmSource;
}): string {
  const isCreditStop = resolveStudioVerdictStatus(params.studioReturnedResult) === StudioVerdict.InsufficientBalance;
  return isCreditStop && params.llmSource === LlmSource.MuggleCredit ? MODEL_SOURCE_CREDIT_STOP_LINE : "";
}
