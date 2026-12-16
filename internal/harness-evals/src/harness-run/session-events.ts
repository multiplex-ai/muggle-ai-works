import type { IHarnessHeadlessSession, IHeadlessSessionReading } from "../drivers/types.js";
import { STDERR_TAIL_CHARS } from "./constants.js";
import { HarnessSessionEventType } from "./types.js";
import type { HarnessSessionEvent, ISessionProcessEnd, ISessionStopRule } from "./types.js";

/** Whether a live session has reached the point its stop rule ends it at: a skill opened, or its tool-call cap. */
export function hasReachedStopPoint (
  sessionReading: IHeadlessSessionReading,
  headlessSession: IHarnessHeadlessSession,
  stopRule: ISessionStopRule,
): boolean {
  const isToolCallCapSpent = stopRule.maxToolCalls !== undefined && sessionReading.toolCalls.length >= stopRule.maxToolCalls;
  const hasOpenedSkill = stopRule.isStoppedAtSkillOpen
    && sessionReading.toolCalls.some((toolCall) => headlessSession.skillOpenedBy(toolCall) !== undefined);
  return isToolCallCapSpent || hasOpenedSkill;
}

/** Whether a stop rule can end a session early at all. */
export function isStopRuleActive (stopRule: ISessionStopRule): boolean {
  return stopRule.isStoppedAtSkillOpen || stopRule.maxToolCalls !== undefined;
}

/**
 * The lines `harness-run` prints for a finished session: each tool call, each followed by the skill it opened if
 * any, the final message, and the session end last.
 *
 * Output shape: `[{ type: "tool_call", tool: "Skill", arguments: { skill: "muggle:muggle-test" } }, { type: "skill_opened", skill: "muggle:muggle-test" }, { type: "session_end", outcome: "completed", exitCode: 0, … }]`
 */
export function buildSessionEvents (
  sessionReading: IHeadlessSessionReading,
  headlessSession: IHarnessHeadlessSession,
  processEnd: ISessionProcessEnd,
): HarnessSessionEvent[] {
  const sessionEvents: HarnessSessionEvent[] = [];
  for (const toolCall of sessionReading.toolCalls) {
    sessionEvents.push({ type: HarnessSessionEventType.ToolCall, tool: toolCall.tool, arguments: toolCall.arguments });
    const openedSkill = headlessSession.skillOpenedBy(toolCall);
    if (openedSkill !== undefined) sessionEvents.push({ type: HarnessSessionEventType.SkillOpened, skill: openedSkill });
  }
  if (sessionReading.finalMessage) sessionEvents.push({ type: HarnessSessionEventType.Message, text: sessionReading.finalMessage });
  sessionEvents.push({
    type: HarnessSessionEventType.SessionEnd,
    outcome: processEnd.outcome,
    exitCode: processEnd.exitCode,
    failureText: processEnd.launchErrorText ?? sessionReading.failureText,
    errorTexts: sessionReading.errorTexts,
    stderr: processEnd.stderr.slice(-STDERR_TAIL_CHARS),
    isTurnCapReached: sessionReading.isTurnCapReached,
  });
  return sessionEvents;
}
