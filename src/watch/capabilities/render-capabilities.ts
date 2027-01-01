import { formatGb } from "../../memory-wait/waitForFreeMemory.js";
import { REMOTE_CONTROL_NAME_COLUMN_WIDTH } from "../constants.js";
import { formatDuration, shortSessionId } from "../format.js";
import { participantLabel } from "../local-e2e/local-e2e-monitor.js";
import { LocalE2eActivity, type LocalE2eSnapshot } from "../local-e2e/types.js";
import { ReloadAction, type ReloadReport, type WatchSnapshot } from "../types.js";
import { NudgeAction, PullRequestArmAction, ReapedWorkWakeAction, type NudgeReport, type PullRequestArmReport, type ReapedWorkReport } from "./types.js";

function decisionRows(report: ReloadReport): string[] {
  return report.decisions.map((decision) => {
    const outcome = report.untrustedSessionIds.includes(decision.sessionId)
      ? " — refused: its workspace takes no background restart"
      : report.failedSessionIds.includes(decision.sessionId)
        ? " — restart failed"
        : "";
    const label = (decision.name ?? "").slice(0, REMOTE_CONTROL_NAME_COLUMN_WIDTH).padEnd(REMOTE_CONTROL_NAME_COLUMN_WIDTH);
    return `  ${decision.action.padEnd(14)} ${shortSessionId(decision.sessionId)} ${label} ${decision.reason}${outcome}`;
  });
}

function countOf(report: ReloadReport, action: ReloadAction): number {
  return report.decisions.filter((decision) => decision.action === action).length;
}

function restartSection(title: string, report: ReloadReport): string[] {
  return [
    "",
    `${title}: ${report.respawnedSessionIds.length} restarted, ${report.failedSessionIds.length} failed, ` +
      `${report.untrustedSessionIds.length} refused, ${countOf(report, ReloadAction.Defer)} waiting, ` +
      `${countOf(report, ReloadAction.Skip) + countOf(report, ReloadAction.NotifyManual)} skipped`,
    ...decisionRows(report),
  ];
}

function armSection(report: PullRequestArmReport): string[] {
  if (!report.isListingAvailable) return ["", "Open pull requests: gh could not list them this tick"];
  const countAction = (action: PullRequestArmAction): number => report.decisions.filter((decision) => decision.action === action).length;
  return [
    "",
    `Unwatched pull requests: ${countAction(PullRequestArmAction.Armed)} armed, ${countAction(PullRequestArmAction.ArmFailed)} failed, ` +
      `${countAction(PullRequestArmAction.NoOwner)} without an owner, ${countAction(PullRequestArmAction.Stale)} stale, ` +
      `${countAction(PullRequestArmAction.Stopped)} stopped, ${countAction(PullRequestArmAction.Deferred)} deferred`,
    ...report.decisions.map((decision) => `  ${decision.action.padEnd(10)} ${`${decision.repo}#${decision.number}`.padEnd(44)} ${decision.reason}`),
  ];
}

function reapedSection(report: ReapedWorkReport): string[] {
  if (report.decisions.length === 0) return [];
  const countAction = (action: ReapedWorkWakeAction): number => report.decisions.filter((decision) => decision.action === action).length;
  return [
    "",
    `Reaped work: ${countAction(ReapedWorkWakeAction.Wake)} woken, ${countAction(ReapedWorkWakeAction.WaitForMemory)} waiting for memory, ` +
      `${countAction(ReapedWorkWakeAction.Defer)} deferred, ${countAction(ReapedWorkWakeAction.Skip)} skipped (free memory ${formatGb(report.freeMemoryBytes)})`,
    ...report.decisions.map(
      (decision) => `  ${decision.action.padEnd(15)} ${shortSessionId(decision.sessionId)} ${decision.reason}${decision.outcome ? ` — ${decision.outcome}` : ""}`,
    ),
  ];
}

function nudgeSection(report: NudgeReport): string[] {
  if (report.decisions.length === 0) return [];
  const countAction = (action: NudgeAction): number => report.decisions.filter((decision) => decision.action === action).length;
  return [
    "",
    `Nudges: ${countAction(NudgeAction.Nudge)} nudged, ${countAction(NudgeAction.Wait)} waiting, ${countAction(NudgeAction.Skip)} skipped`,
    ...report.decisions.map(
      (decision) =>
        `  ${decision.action.padEnd(6)} ${shortSessionId(decision.sessionId)} ${decision.name ?? ""} — ${decision.reason}${decision.outcome ? ` — ${decision.outcome}` : ""}`,
    ),
  ];
}

function localE2eSection(localE2e: LocalE2eSnapshot, nowMs: number): string[] {
  if (localE2e.holder === undefined) {
    return ["", `Local E2E: free, ${localE2e.waiters.length} runs waiting, ${localE2e.queueLength} checkouts queued`];
  }
  const holder = localE2e.holder;
  const quietFor = localE2e.activity === LocalE2eActivity.Idle ? `, idle ${formatDuration(nowMs - Date.parse(holder.quietSince))}` : "";
  return [
    "",
    `Local E2E: held by ${participantLabel(holder)} since ${holder.since}, ${localE2e.activity}${quietFor}` +
      `${localE2e.isOccupiedIdle ? " — occupied idle" : ""}; ${localE2e.waiters.length} runs waiting, ${localE2e.queueLength} checkouts queued`,
    ...[...localE2e.waiters, ...localE2e.queue].map((participant) => `  waiting  ${participantLabel(participant)}`),
  ];
}

/** The `muggle watch status` sections of the standing service's capabilities; none for a snapshot an earlier release wrote. */
export function renderCapabilitySections(snapshot: WatchSnapshot, nowMs: number): string[] {
  if (snapshot.capabilities === undefined) return [];
  const lines = ["", "Capabilities:"];
  for (const state of snapshot.capabilities) {
    lines.push(`  ${(state.isOn ? "on" : "off").padEnd(4)} ${state.label.padEnd(26)} ${state.preferenceKey}=${state.preferenceValue}`);
  }
  if (snapshot.freeMemoryBytes !== undefined) lines.push(`  free memory ${formatGb(snapshot.freeMemoryBytes)}`);
  const keptDown = snapshot.keptDownSessions ?? [];
  if (keptDown.length > 0) lines.push(`  kept down: ${keptDown.map((entry) => entry.sessionRef).join(", ")}`);
  if (snapshot.restoreSessions) lines.push(...restartSection("Offline sessions", snapshot.restoreSessions));
  if (snapshot.alignTitles) {
    const mismatched = snapshot.alignTitles.titles.filter((title) => !title.isMatching).length;
    lines.push(...restartSection(`Titles (${mismatched} of ${snapshot.alignTitles.titles.length} differ)`, snapshot.alignTitles));
  }
  if (snapshot.armPullRequests) lines.push(...armSection(snapshot.armPullRequests));
  if (snapshot.reapedWork) lines.push(...reapedSection(snapshot.reapedWork));
  if (snapshot.nudges) lines.push(...nudgeSection(snapshot.nudges));
  if (snapshot.localE2e) lines.push(...localE2eSection(snapshot.localE2e, nowMs));
  lines.push("", "Isolation: file access and child processes held to the service's roots in code; `muggle watch audit` shows how each layer is enforced");
  return lines;
}
