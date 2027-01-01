import { formatGb } from "../../memory-wait/waitForFreeMemory.js";
import { formatDuration, shortSessionId } from "../format.js";
import { WatcherLiveness } from "../types.js";
import { isAtLimit, isNearLimit } from "./account-usage.js";
import { HEALTH_DISPLAY_ORDER, LIST_NAME_COLUMN_WIDTH } from "./constants.js";
import { finishedSessionsInMemory, heldMemoryBytes } from "./finished-sessions.js";
import { SessionHealth, type AccountUsage, type SessionRegister, type SessionRegisterEntry } from "./types.js";

const UNKNOWN_FACT = "unknown";

function memoryCell(entry: SessionRegisterEntry): string {
  if (entry.isParked) return "parked";
  if (entry.isInMemory === false) return "offline";
  return entry.memoryBytes === undefined ? UNKNOWN_FACT : formatGb(entry.memoryBytes);
}

function watcherCell(entry: SessionRegisterEntry): string {
  if (entry.watchers.length === 0) return "none";
  const liveCount = entry.watchers.filter((watcher) => watcher.liveness !== WatcherLiveness.Dead).length;
  return `${liveCount}/${entry.watchers.length} live`;
}

function remoteControlCell(entry: SessionRegisterEntry): string {
  if (entry.isRemoteControlLinked === undefined) return UNKNOWN_FACT;
  return entry.isRemoteControlLinked ? "on" : "off";
}

function sessionRows(entry: SessionRegisterEntry, nowMs: number): string[] {
  const lastActive = entry.lastTurnAtMs === undefined ? UNKNOWN_FACT : `${formatDuration(nowMs - entry.lastTurnAtMs)} ago`;
  const cells = [
    entry.health.padEnd(10),
    shortSessionId(entry.sessionId),
    (entry.name ?? "(unnamed)").slice(0, LIST_NAME_COLUMN_WIDTH).padEnd(LIST_NAME_COLUMN_WIDTH),
    entry.agent.padEnd(6),
    (entry.accountId === undefined ? UNKNOWN_FACT : shortSessionId(entry.accountId)).padEnd(8),
    lastActive.padEnd(12),
    memoryCell(entry).padEnd(8),
    `remote ${remoteControlCell(entry)}`.padEnd(14),
    `watchers ${watcherCell(entry)}`.padEnd(18),
    entry.healthReason,
  ];
  const isNextStepUseful = entry.nextStep !== undefined && [SessionHealth.Slacking, SessionHealth.AtLimit, SessionHealth.NeedsYou].includes(entry.health);
  return [
    `  ${cells.join("  ")}`,
    ...(isNextStepUseful ? [`      next: ${entry.nextStep}`] : []),
    `      history: ${entry.transcriptPath ?? UNKNOWN_FACT}`,
  ];
}

function accountRow(usage: AccountUsage, nowMs: number): string {
  const windows = usage.windows.map((window) => `${window.name} ${window.usedPercent}% used, resets in ${formatDuration(window.resetsAtMs - nowMs)}`);
  const mark = isAtLimit(usage) ? " — at its limit" : isNearLimit(usage) ? " — near its limit" : "";
  return `  ${usage.agent.padEnd(6)}  ${usage.accountId === undefined ? UNKNOWN_FACT : shortSessionId(usage.accountId)}  ${windows.join("; ")}${mark}`;
}

// Claude opens a session before its first prompt; an empty one is nobody's work.
function isNotStarted(entry: SessionRegisterEntry): boolean {
  return entry.health === SessionHealth.Unknown && entry.lastTurnAtMs === undefined && entry.declaredState === undefined && entry.isInMemory === true;
}

function parkingOffer(entries: SessionRegisterEntry[], nowMs: number): string[] {
  const parkable = finishedSessionsInMemory(entries, nowMs);
  if (parkable.length === 0) return [];
  const subject = parkable.length === 1 ? "1 finished session idle for a day holds" : `${parkable.length} finished sessions idle for a day hold`;
  return [`${subject} ${formatGb(heldMemoryBytes(parkable))}; \`muggle watch park --finished\` frees it`];
}

/**
 * The session list as text: what needs action first, finished sessions folded
 * into the counts, then each account's usage.
 *
 * @param isEverythingShown - List finished and not-started sessions too.
 */
export function renderRegister(register: SessionRegister, nowMs: number, isEverythingShown: boolean): string {
  const notStarted = register.entries.filter(isNotStarted);
  const started = register.entries.filter((entry) => !notStarted.includes(entry));
  const counts = HEALTH_DISPLAY_ORDER.map((health) => `${started.filter((entry) => entry.health === health).length} ${health}`);
  if (notStarted.length > 0) counts.push(`${notStarted.length} not started`);
  const listed = (isEverythingShown ? register.entries : started.filter((entry) => entry.health !== SessionHealth.Finished))
    .slice()
    .sort((left, right) => HEALTH_DISPLAY_ORDER.indexOf(left.health) - HEALTH_DISPLAY_ORDER.indexOf(right.health) || (right.lastTurnAtMs ?? 0) - (left.lastTurnAtMs ?? 0));
  return [
    `Sessions: ${counts.join(" · ")}`,
    ...listed.flatMap((entry) => sessionRows(entry, nowMs)),
    ...parkingOffer(register.entries, nowMs),
    "Accounts:",
    ...(register.accountUsage.length === 0 ? ["  no usage recorded yet; `muggle watch usage-tap on` reads Claude's"] : register.accountUsage.map((usage) => accountRow(usage, nowMs))),
    "",
  ].join("\n");
}
