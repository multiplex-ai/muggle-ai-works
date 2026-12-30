import { SECTION_HEADING_LINE, SLOT_PREFLIGHT_ANSWERS_HEADING } from "./constants.js";

/** The lines of a slot `state.md`'s `## Pre-flight answers` section, up to the next heading; none without the section. */
export function readPreflightAnswerLines(stateText: string): string[] {
  const lines = stateText.split(/\r?\n/);
  const headingAt = lines.findIndex((line) => SLOT_PREFLIGHT_ANSWERS_HEADING.test(line));
  if (headingAt < 0) return [];
  const nextHeadingAt = lines.findIndex((line, index) => index > headingAt && SECTION_HEADING_LINE.test(line));
  return lines.slice(headingAt + 1, nextHeadingAt < 0 ? undefined : nextHeadingAt);
}
