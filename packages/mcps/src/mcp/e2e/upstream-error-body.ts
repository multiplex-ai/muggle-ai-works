import { ERROR_BODY_MESSAGE_FIELD } from "./upstream-client-constants.js";

function isPlainObject(candidate: unknown): candidate is Record<string, unknown> {
  return typeof candidate === "object" && candidate !== null && !Array.isArray(candidate);
}

/**
 * The facts an upstream error body carries: every field except its prose message.
 *
 * @param errorBody - The parsed response body of a failed upstream call, of any shape.
 * @returns The facts, or undefined when the body is not an object or holds only a message.
 *
 * Output shape: `{ error: "INSUFFICIENT_BALANCE", code: "INSUFFICIENT_BALANCE", topUpPath: "/billing", canViewerPurchase: true }`
 */
export function readUpstreamErrorFacts(errorBody: unknown): Record<string, unknown> | undefined {
  if (!isPlainObject(errorBody)) {
    return undefined;
  }
  const facts = Object.fromEntries(
    Object.entries(errorBody).filter(([fieldName]) => fieldName !== ERROR_BODY_MESSAGE_FIELD),
  );
  return Object.keys(facts).length > 0 ? facts : undefined;
}

/**
 * The machine-readable `code` of an upstream error body.
 *
 * @param errorBody - The parsed response body of a failed upstream call, of any shape.
 * @returns The code, or undefined when the body names none.
 */
export function readUpstreamErrorBodyCode(errorBody: unknown): string | undefined {
  if (!isPlainObject(errorBody)) {
    return undefined;
  }
  return typeof errorBody.code === "string" && errorBody.code.length > 0 ? errorBody.code : undefined;
}

/**
 * The prose `message` of an upstream error body.
 *
 * @param errorBody - The parsed response body of a failed upstream call, of any shape.
 * @returns The message, or undefined when the body carries none.
 */
export function readUpstreamErrorBodyMessage(errorBody: unknown): string | undefined {
  if (!isPlainObject(errorBody)) {
    return undefined;
  }
  const bodyMessage = errorBody[ERROR_BODY_MESSAGE_FIELD];
  return typeof bodyMessage === "string" && bodyMessage.length > 0 ? bodyMessage : undefined;
}
