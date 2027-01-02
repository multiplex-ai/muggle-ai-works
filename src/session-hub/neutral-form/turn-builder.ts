import { NEUTRAL_FORM_VERSION, SESSION_TITLE_MAX_CHARS } from "../constants.js";
import { OmittedKind, TurnRole, type HarnessKind, type NeutralTurn, type OmittedCounts, type ProjectReference, type SessionHeader } from "../types.js";

/** A count of zero for every omitted kind. */
export function emptyOmittedCounts(): OmittedCounts {
  return Object.fromEntries(Object.values(OmittedKind).map((kind) => [kind, 0])) as OmittedCounts;
}

/**
 * Adds a piece of text to the turn list, merging it into the last turn when the same role spoke it, so the form
 * alternates user and assistant the way both harnesses resume.
 */
export function appendTurnPiece(turns: NeutralTurn[], piece: NeutralTurn): void {
  if (piece.text === "") return;
  const lastTurn = turns[turns.length - 1];
  if (lastTurn !== undefined && lastTurn.role === piece.role) {
    lastTurn.text = `${lastTurn.text}\n${piece.text}`;
    lastTurn.toolCallCount += piece.toolCallCount;
    return;
  }
  turns.push({ ...piece });
}

/** The session title: its first user message on one line, cut to the title length. */
export function titleFromTurns(turns: NeutralTurn[]): string {
  const firstUserText = turns.find((turn) => turn.role === TurnRole.User)?.text ?? "";
  const oneLine = firstUserText.replace(/\s+/g, " ").trim();
  return oneLine.length > SESSION_TITLE_MAX_CHARS ? `${oneLine.slice(0, SESSION_TITLE_MAX_CHARS - 1)}…` : oneLine;
}

/** Assembles a session header from what a reader found. */
export function buildSessionHeader(fields: {
  harness: HarnessKind;
  nativeSessionId: string;
  turns: NeutralTurn[];
  model: string | null;
  project: ProjectReference;
  omitted: OmittedCounts;
}): SessionHeader {
  const timestamps = fields.turns.map((turn) => turn.timestamp).filter((timestamp): timestamp is string => timestamp !== null);
  return {
    formatVersion: NEUTRAL_FORM_VERSION,
    harness: fields.harness,
    nativeSessionId: fields.nativeSessionId,
    title: titleFromTurns(fields.turns),
    startedAt: timestamps[0] ?? null,
    updatedAt: timestamps[timestamps.length - 1] ?? null,
    model: fields.model,
    project: fields.project,
    omitted: fields.omitted,
    parentArchiveSessionId: null,
  };
}

/** Reads a string field, or null when it is missing or not a string. */
export function stringField(record: unknown, key: string): string | null {
  if (record === null || typeof record !== "object") return null;
  const value = (record as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
}
