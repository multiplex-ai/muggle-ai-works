import { getLogger } from "../../../shared/logger.js";
import type { ILocalExecutionLockHandle } from "./local-execution-lock-types.js";
import { createStdoutLineReader } from "./stdout-line-reader.js";
import {
  STUDIO_USER_HANDOVER_STDOUT_PREFIX,
  USER_HANDOVER_END_REPORT_GRACE_MS,
  USER_HANDOVER_TIMEOUT_MAX_SECONDS,
} from "./studio-user-handover-constants.js";
import {
  type IInputRequest,
  type IRunUserHandover,
  type ISecretEntryMetadata,
  type IStudioUserHandoverEvent,
  type StudioUserHandoverListener,
  InputRequestKindEnum,
  SecretEntryKindEnum,
  UserHandoverAnswerSourceEnum,
  UserHandoverOutcomeEnum,
  UserHandoverStateEnum,
} from "./studio-user-handover-types.js";

const knownHandoverStates = new Set<string>(Object.values(UserHandoverStateEnum));
const knownHandoverOutcomes = new Set<string>(Object.values(UserHandoverOutcomeEnum));
const knownAnswerSources = new Set<string>(Object.values(UserHandoverAnswerSourceEnum));
const knownInputRequestKinds = new Set<string>(Object.values(InputRequestKindEnum));
const knownSecretEntryKinds = new Set<string>(Object.values(SecretEntryKindEnum));
const optionalInputRequestTextFields = ["content", "destination", "site", "entryName"] as const;

function isPositiveInteger(candidate: unknown): candidate is number {
  return typeof candidate === "number" && Number.isInteger(candidate) && candidate > 0;
}

function isNonEmptyString(candidate: unknown): candidate is string {
  return typeof candidate === "string" && candidate.trim() !== "";
}

function readInputRequest(candidate: unknown): IInputRequest | undefined {
  if (typeof candidate !== "object" || candidate === null) return undefined;
  const requestFields = candidate as Record<string, unknown>;
  if (typeof requestFields.kind !== "string" || !knownInputRequestKinds.has(requestFields.kind)) return undefined;
  if (!isNonEmptyString(requestFields.prompt)) return undefined;
  const inputRequest: IInputRequest = { kind: requestFields.kind as InputRequestKindEnum, prompt: requestFields.prompt };
  for (const fieldName of optionalInputRequestTextFields) {
    if (typeof requestFields[fieldName] === "string") inputRequest[fieldName] = requestFields[fieldName] as string;
  }
  return inputRequest;
}

function readSecretEntry(candidate: unknown): ISecretEntryMetadata | undefined {
  if (typeof candidate !== "object" || candidate === null) return undefined;
  const { name, kind, site, fieldNames, hint } = candidate as Record<string, unknown>;
  const isWellFormed =
    isNonEmptyString(name) &&
    typeof kind === "string" &&
    knownSecretEntryKinds.has(kind) &&
    typeof site === "string" &&
    typeof hint === "string" &&
    Array.isArray(fieldNames) &&
    fieldNames.every((fieldName: unknown) => typeof fieldName === "string");
  return isWellFormed
    ? { name: name, kind: kind as SecretEntryKindEnum, site: site, fieldNames: fieldNames as string[], hint: hint }
    : undefined;
}

// Fields a newer Studio adds; each is kept only when well-formed, so an older Studio's lines still parse.
function readOptionalHandoverFields(markerPayload: Record<string, unknown>): Partial<IStudioUserHandoverEvent> {
  const { handoverId, screenshotPath, answeredFrom, withMessage } = markerPayload;
  const inputRequest = readInputRequest(markerPayload.inputRequest);
  const secretEntry = readSecretEntry(markerPayload.secretEntry);
  return {
    ...(isNonEmptyString(handoverId) ? { handoverId: handoverId } : {}),
    ...(isNonEmptyString(screenshotPath) ? { screenshotPath: screenshotPath } : {}),
    ...(typeof answeredFrom === "string" && knownAnswerSources.has(answeredFrom)
      ? { answeredFrom: answeredFrom as UserHandoverAnswerSourceEnum }
      : {}),
    ...(withMessage === true ? { withMessage: true } : {}),
    ...(inputRequest ? { inputRequest: inputRequest } : {}),
    ...(secretEntry ? { secretEntry: secretEntry } : {}),
  };
}

function readHandoverEvent(markerPayload: Record<string, unknown>): IStudioUserHandoverEvent | null {
  const { state, instruction, stepNumber, timeoutSeconds, outcome } = markerPayload;
  if (typeof state !== "string" || !knownHandoverStates.has(state)) return null;
  if (typeof instruction !== "string" || instruction.trim() === "" || !isPositiveInteger(stepNumber)) return null;
  const optionalFields = readOptionalHandoverFields(markerPayload);

  if (state === UserHandoverStateEnum.Waiting) {
    if (timeoutSeconds !== undefined && !isPositiveInteger(timeoutSeconds)) return null;
    return {
      state: UserHandoverStateEnum.Waiting,
      instruction: instruction,
      stepNumber: stepNumber,
      ...(timeoutSeconds !== undefined ? { timeoutSeconds: timeoutSeconds } : {}),
      ...optionalFields,
    };
  }

  if (state === UserHandoverStateEnum.Submitted) {
    return optionalFields.handoverId !== undefined
      ? { state: UserHandoverStateEnum.Submitted, instruction: instruction, stepNumber: stepNumber, ...optionalFields }
      : null;
  }

  if (typeof outcome !== "string" || !knownHandoverOutcomes.has(outcome)) return null;
  return {
    state: UserHandoverStateEnum.Ended,
    instruction: instruction,
    stepNumber: stepNumber,
    outcome: outcome as UserHandoverOutcomeEnum,
    ...optionalFields,
  };
}

/**
 * Read a handover event from one Studio stdout line.
 *
 * @returns The event, or null when the line is not a well-formed handover line.
 */
export function parseStudioUserHandoverLine(stdoutLine: string): IStudioUserHandoverEvent | null {
  const trimmedLine = stdoutLine.trim();
  if (!trimmedLine.startsWith(STUDIO_USER_HANDOVER_STDOUT_PREFIX)) return null;
  try {
    const markerPayload: unknown = JSON.parse(trimmedLine.slice(STUDIO_USER_HANDOVER_STDOUT_PREFIX.length));
    return typeof markerPayload === "object" && markerPayload !== null && !Array.isArray(markerPayload)
      ? readHandoverEvent(markerPayload as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Build a stdout chunk consumer that tells the listener each handover event Studio prints. A line split across
 * chunks is read once whole.
 */
export function createStudioUserHandoverStdoutReader(listener: StudioUserHandoverListener): (stdoutChunk: string) => void {
  return createStdoutLineReader((stdoutLine: string) => {
    const handoverEvent = parseStudioUserHandoverLine(stdoutLine);
    if (handoverEvent !== null) listener(handoverEvent);
  });
}

/**
 * The longest a handover's wait can pause the run: Studio's handover time limit, or the longest a caller may set
 * when Studio named none, plus the grace for Studio to report the end.
 */
export function resolveLongestHandoverWaitMs(handoverEvent: IStudioUserHandoverEvent): number {
  return (handoverEvent.timeoutSeconds ?? USER_HANDOVER_TIMEOUT_MAX_SECONDS) * 1000 + USER_HANDOVER_END_REPORT_GRACE_MS;
}

/**
 * Keep a run's place in the local-execution lock through each handover wait: the run's hold deadline moves later by
 * the longest the wait can last, so no other checkout takes the lock while the person uses the window.
 */
export function createHandoverLockListener(lockHandle: ILocalExecutionLockHandle): StudioUserHandoverListener {
  return (handoverEvent: IStudioUserHandoverEvent) => {
    if (handoverEvent.state !== UserHandoverStateEnum.Waiting) return;
    lockHandle.extendHoldDeadline(resolveLongestHandoverWaitMs(handoverEvent)).catch((error: unknown) => {
      getLogger().warn("Local-execution lock did not extend for a handover wait", {
        stepNumber: handoverEvent.stepNumber,
        error: error instanceof Error ? error.message : String(error),
      });
    });
  };
}

/**
 * Build a run's handover record from the latest event. An ending keeps the start time of the wait it ends; an ending
 * with no wait before it starts now. The start-of-wait screenshot is kept only while the wait lasts.
 *
 * @param params.handoverEvent - The event Studio printed.
 * @param params.previousHandover - The run's handover record before this event, if any.
 * @param params.reportedAt - When the event arrived (ISO 8601).
 */
export function buildRunUserHandover(params: {
  handoverEvent: IStudioUserHandoverEvent;
  previousHandover: IRunUserHandover | undefined;
  reportedAt: string;
}): IRunUserHandover {
  const { handoverEvent, previousHandover } = params;
  const isEndingPreviousWait =
    handoverEvent.state === UserHandoverStateEnum.Ended &&
    previousHandover?.state === UserHandoverStateEnum.Waiting &&
    previousHandover.stepNumber === handoverEvent.stepNumber;
  return {
    state: handoverEvent.state,
    instruction: handoverEvent.instruction,
    stepNumber: handoverEvent.stepNumber,
    startedAt: isEndingPreviousWait ? previousHandover.startedAt : params.reportedAt,
    ...(handoverEvent.outcome !== undefined ? { outcome: handoverEvent.outcome } : {}),
    ...(handoverEvent.handoverId !== undefined ? { handoverId: handoverEvent.handoverId } : {}),
    ...(handoverEvent.state === UserHandoverStateEnum.Waiting && handoverEvent.screenshotPath !== undefined
      ? { screenshotPath: handoverEvent.screenshotPath }
      : {}),
    ...(handoverEvent.answeredFrom !== undefined ? { answeredFrom: handoverEvent.answeredFrom } : {}),
    ...(handoverEvent.withMessage === true ? { withMessage: true } : {}),
    ...(handoverEvent.inputRequest !== undefined ? { inputRequest: handoverEvent.inputRequest } : {}),
    ...(handoverEvent.secretEntry !== undefined ? { secretEntry: handoverEvent.secretEntry } : {}),
  };
}
