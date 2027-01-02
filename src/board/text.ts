import { MAX_TEXT_LENGTH } from "./constants.js";

/** `text` trimmed to one line of at most `MAX_TEXT_LENGTH` characters, with an ellipsis when cut. */
export function clipText(text: string): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > MAX_TEXT_LENGTH ? `${oneLine.slice(0, MAX_TEXT_LENGTH - 1)}…` : oneLine;
}

/** An ISO timestamp for `ms`, or undefined for a missing or unreadable one. */
export function isoOf(ms: number | undefined): string | undefined {
  return ms === undefined || !Number.isFinite(ms) ? undefined : new Date(ms).toISOString();
}

/** The newest of several ISO timestamps; the epoch when none is given. */
export function latestIso(timestamps: Array<string | undefined>): string {
  const times = timestamps.filter((timestamp): timestamp is string => timestamp !== undefined).map((timestamp) => Date.parse(timestamp)).filter(Number.isFinite);
  return new Date(times.length === 0 ? 0 : Math.max(...times)).toISOString();
}
