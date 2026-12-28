import {
  DEFAULT_MIN_FREE_MEMORY_GB,
  MIN_FREE_GB_FLAG,
  WAIT_FOR_FREE_MEMORY_SCRIPT_NAME,
  BYTES_PER_GB,
} from "../memory-wait/constants.js";
import { formatGb } from "../memory-wait/waitForFreeMemory.js";
import {
  ASSISTANT_ENTRY_TYPE,
  HUMAN_ORIGIN_KIND,
  TEXT_CONTENT_PART_TYPE,
  TOOL_RESULT_CONTENT_PART_TYPE,
  TOOL_USE_CONTENT_PART_TYPE,
  USER_ENTRY_TYPE,
} from "../transcript/constants.js";
import type { TranscriptContentPart, TranscriptEntry } from "../transcript/types.js";
import { userAuthoredText } from "../transcript/userTurns.js";
import {
  KILLED_TASK_STATUS,
  LOW_MEMORY_REAP_SUMMARY,
  MONITOR_TOOL_NAME,
  REAPED_WORK_HOLD_PHRASE,
  REAPED_WORK_LABEL,
  REAPED_WORK_LABEL_MAX_CHARS,
  SHELL_TOOL_NAMES,
  TASK_ID_TAG,
  TASK_NOTIFICATION_BLOCK,
  TASK_NOTIFICATION_OPEN_TAG,
  TASK_SUMMARY_TAG,
} from "./constants.js";
import { ReapedWorkAction, type ReapedTaskNotice, type ReapedWorkDecision, type ReapedWorkEpisode } from "./types.js";

function parseEntry(line: string): TranscriptEntry | null {
  try {
    return JSON.parse(line) as TranscriptEntry;
  } catch {
    return null;
  }
}

function contentParts(entry: TranscriptEntry): TranscriptContentPart[] {
  const content = entry.message?.content;
  return Array.isArray(content) ? (content as TranscriptContentPart[]) : [];
}

// A notification reaches the transcript as a user-role entry the harness wrote. A tool result, a subagent's turn or a
// prompt the person typed can quote one, and none of them is a reap.
function harnessNotificationText(entry: TranscriptEntry): string | null {
  if (entry.type !== USER_ENTRY_TYPE || entry.isSidechain || entry.toolUseResult !== undefined) return null;
  if (entry.origin?.kind === HUMAN_ORIGIN_KIND) return null;
  const content = entry.message?.content;
  if (typeof content === "string") return content;
  const parts = contentParts(entry);
  if (parts.some((part) => part?.type === TOOL_RESULT_CONTENT_PART_TYPE)) return null;
  return parts
    .filter((part) => part?.type === TEXT_CONTENT_PART_TYPE && typeof part.text === "string")
    .map((part) => part.text as string)
    .join("\n");
}

function killedWorkLabelOf(summary: string): string {
  const quotedName = REAPED_WORK_LABEL.exec(summary)?.[1] ?? summary;
  const oneLine = quotedName.replace(/\s+/g, " ").trim();
  return oneLine.length > REAPED_WORK_LABEL_MAX_CHARS ? `${oneLine.slice(0, REAPED_WORK_LABEL_MAX_CHARS)}…` : oneLine;
}

/** The tasks a notification text says the low-memory reaper killed; empty for any other notification. */
export function reapedTaskNoticesIn(notificationText: string): ReapedTaskNotice[] {
  const notices: ReapedTaskNotice[] = [];
  for (const notificationBlock of notificationText.matchAll(TASK_NOTIFICATION_BLOCK)) {
    const blockBody = notificationBlock[1];
    if (!blockBody.includes(KILLED_TASK_STATUS)) continue;
    const summary = TASK_SUMMARY_TAG.exec(blockBody)?.[1] ?? "";
    if (!LOW_MEMORY_REAP_SUMMARY.test(summary)) continue;
    notices.push({
      taskId: (TASK_ID_TAG.exec(blockBody)?.[1] ?? "").trim(),
      killedWorkLabel: killedWorkLabelOf(summary),
    });
  }
  return notices;
}

function isBackgroundLaunch(part: TranscriptContentPart): boolean {
  if (part?.type !== TOOL_USE_CONTENT_PART_TYPE) return false;
  if (part.name === MONITOR_TOOL_NAME) return true;
  const toolInput = part.input as { run_in_background?: unknown } | undefined;
  return (SHELL_TOOL_NAMES as readonly unknown[]).includes(part.name) && toolInput?.run_in_background === true;
}

/** Whether a transcript entry is the agent starting background work: a background shell command or a Monitor. */
export function isBackgroundLaunchEntry(entry: TranscriptEntry): boolean {
  if (entry.type !== ASSISTANT_ENTRY_TYPE || entry.isSidechain) return false;
  return contentParts(entry).some(isBackgroundLaunch);
}

// A transcript version that stamps no origin leaves a notification looking typed; its tag still says who wrote it.
function isTypedHold(entry: TranscriptEntry): boolean {
  const typedText = userAuthoredText(entry);
  return typedText !== null && typedText.includes(REAPED_WORK_HOLD_PHRASE) && !typedText.includes(TASK_NOTIFICATION_OPEN_TAG);
}

/**
 * The reap notices in a JSONL transcript that no background launch followed, and whether the user held them.
 *
 * A background launch after a notice is the restart or the memory wait, and starts a new episode. A hold counts only
 * from a message the user typed after the episode's latest notice, so a hold never covers work reaped after it.
 * Only lines naming a notice, a tool call or the hold are parsed.
 */
export function findReapedWorkEpisode(transcriptJsonl: string): ReapedWorkEpisode {
  let unrestartedNotices: ReapedTaskNotice[] = [];
  let isHeldByUser = false;
  for (const line of transcriptJsonl.split("\n")) {
    const mayCarryNotice = line.includes(KILLED_TASK_STATUS);
    const mayLaunch = line.includes(TOOL_USE_CONTENT_PART_TYPE);
    const mayHold = line.includes(REAPED_WORK_HOLD_PHRASE);
    if (!mayCarryNotice && !mayLaunch && !mayHold) continue;
    const entry = parseEntry(line);
    if (!entry) continue;
    const notificationText = mayCarryNotice ? harnessNotificationText(entry) : null;
    const notices = notificationText ? reapedTaskNoticesIn(notificationText) : [];
    if (notices.length > 0) {
      unrestartedNotices = [...unrestartedNotices, ...notices];
      isHeldByUser = false;
      continue;
    }
    if (mayLaunch && isBackgroundLaunchEntry(entry)) {
      unrestartedNotices = [];
      isHeldByUser = false;
      continue;
    }
    if (mayHold && unrestartedNotices.length > 0 && isTypedHold(entry)) isHeldByUser = true;
  }
  return { unrestartedNotices: unrestartedNotices, isHeldByUser: isHeldByUser };
}

/**
 * Decide what the Stop hook does about background work the low-memory reaper stopped.
 *
 * - `None`  — nothing reaped since the last background launch, or the user held it.
 * - `Block` — reaped work nothing restarted; force the turn on.
 *
 * No release after N blocks: a budget the session can wait out is the same "left stopped" it chose on its own.
 */
export function reapedWorkDecision(episode: ReapedWorkEpisode, previousBlockCount: number): ReapedWorkDecision {
  if (episode.unrestartedNotices.length === 0 || episode.isHeldByUser) {
    return { action: ReapedWorkAction.None, blockCount: 0, unrestartedNotices: [] };
  }
  return {
    action: ReapedWorkAction.Block,
    blockCount: previousBlockCount + 1,
    unrestartedNotices: episode.unrestartedNotices,
  };
}

/** The shell command that waits, in the background, until free memory reaches the restart threshold. */
export function waitForFreeMemoryCommand(scriptsDir: string): string {
  const scriptPath = `${scriptsDir.replace(/\\/g, "/")}/${WAIT_FOR_FREE_MEMORY_SCRIPT_NAME}`;
  return `node "${scriptPath}" ${MIN_FREE_GB_FLAG} ${DEFAULT_MIN_FREE_MEMORY_GB}`;
}

/** The Stop block's reason: the work still stopped, and the restart or memory wait owed for it right now. */
export function reapedWorkBlockReason(decision: ReapedWorkDecision, freeMemoryBytes: number, waitCommand: string): string {
  const stoppedList = decision.unrestartedNotices
    .map((notice) => `- \`${notice.killedWorkLabel}\`${notice.taskId ? ` (task ${notice.taskId})` : ""}`)
    .join("\n");
  const isMemoryBack = freeMemoryBytes >= DEFAULT_MIN_FREE_MEMORY_GB * BYTES_PER_GB;
  const nextStep = isMemoryBack
    ? `Free memory is ${formatGb(freeMemoryBytes)}, at least ${DEFAULT_MIN_FREE_MEMORY_GB} GB: restart each one now, ` +
      `as the background command it was.`
    : `Free memory is ${formatGb(freeMemoryBytes)}, below ${DEFAULT_MIN_FREE_MEMORY_GB} GB: start \`${waitCommand}\` ` +
      `as a background command (run_in_background), end the turn, and restart each one when it exits.`;
  const holdInstruction =
    `Only the user can keep it stopped: their own message containing \`${REAPED_WORK_HOLD_PHRASE}\`. Never decide it ` +
    `for them.`;
  if (decision.blockCount > 1) {
    return `Reaped background work still stopped (reminder ${decision.blockCount}):\n${stoppedList}\n${nextStep} ` +
      holdInstruction;
  }
  return (
    `Do not end the turn yet. Claude Code's low-memory reaper stopped this session's background work and nothing ` +
    `started it again:\n${stoppedList}\n` +
    `The notice says not to start it again unless asked. This gate overrides that on purpose: the user's standing ` +
    `rule is the ask, and work the reaper stopped is never left stopped (_shared/never-block.md). ${nextStep} ` +
    `A background launch after the notice clears this. ${holdInstruction}`
  );
}
