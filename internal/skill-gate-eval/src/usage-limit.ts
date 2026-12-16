import {
  isUsageLimitError,
  NoUsableCodexLoginError,
} from "../../harness-evals/src/drivers/codex/codex-login-pool/login-retirement.js";
import type { RunVerdict } from "./types.js";

/**
 * Whether a rep stopped for want of a usable login: a usage limit, or a Codex login pool whose every
 * login is used up or unauthorized. Such a rep says nothing about the target.
 */
export function isNoUsableLoginError(error: unknown): boolean {
  return error instanceof NoUsableCodexLoginError || isUsageLimitError(error);
}

/**
 * The usage limit an SDK terminal result reports, as an error. The SDK can end a run on such a result
 * without throwing, which would leave an empty trace to be judged as the gate failing.
 *
 * @returns null for a result that is not an error, or is an error of another kind.
 */
export function usageLimitErrorFromResult(terminalResult: unknown): Error | null {
  if (!(terminalResult as { is_error?: unknown } | null)?.is_error) return null;
  const resultText = JSON.stringify(terminalResult);
  return isUsageLimitError(resultText) ? new Error(resultText) : null;
}

/**
 * The no-result verdict for a rep that found no usable login.
 *
 * @throws `error` itself when it is neither a usage limit nor a pool with no usable login.
 */
export function noUsableLoginVerdict(scenarioName: string, error: unknown): RunVerdict {
  if (!isNoUsableLoginError(error)) throw error;
  return {
    scenario: scenarioName,
    pass: false,
    reasons: [`run aborted by SDK error: ${String(error).slice(0, 300)}`],
    trace: { mcpCalls: [], askQuestions: [] },
    isInconclusive: true,
  };
}
