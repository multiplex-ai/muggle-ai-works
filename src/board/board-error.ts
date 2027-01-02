import { BOARD_ERROR_MESSAGES } from "./constants.js";
import type { BoardError, BoardErrorBody, BoardErrorCode } from "./types.js";

/** A refusal with its code and the facts behind it. */
export function boardError(code: BoardErrorCode, facts: BoardError["facts"] = {}): BoardError {
  return { code: code, facts: facts };
}

/** The JSON body a refused request answers with. */
export function boardErrorBody(code: BoardErrorCode, facts: BoardError["facts"] = {}): BoardErrorBody {
  return { error: boardError(code, facts) };
}

/**
 * One line for a person reading a terminal, filled from the error's facts.
 * Output shape: `"there is no bucket b-1a2b"`
 */
export function describeBoardError(error: BoardError): string {
  return BOARD_ERROR_MESSAGES[error.code].replace(/\{(\w+)\}/g, (placeholder, name: string) => String(error.facts[name] ?? placeholder));
}
