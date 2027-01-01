import { FIRST_RUN_WINDOW_MS, IDLE_RELEASE_MS, SERVE_WINDOW_MS } from "../../../packages/mcps/src/shared/service-stack/service-stack-constants.js";
import { WATCH_FINDING_SEVERITY } from "../constants.js";
import { formatDuration } from "../format.js";
import { WatchEventKind, WatchEventSource, WatchFindingCode, type WatchEvent, type WatchFinding } from "../types.js";
import {
  LocalE2eActivity,
  type LocalE2eHolder,
  type LocalE2eLedgerState,
  type LocalE2eParticipant,
  type LocalE2eSnapshot,
  type LocalE2eSources,
  type ParticipantSessionResolver,
} from "./types.js";

/** The product's idle window for a lease: after its last run, or, for one that never ran, its serve and first-run windows. */
export function idleWindowFor(hasRun: boolean): number {
  return hasRun ? IDLE_RELEASE_MS : SERVE_WINDOW_MS + FIRST_RUN_WINDOW_MS;
}

function withSession(participant: LocalE2eParticipant, resolveSession: ParticipantSessionResolver): LocalE2eParticipant {
  const session = resolveSession(participant);
  return {
    ...participant,
    ...(session.sessionId === undefined ? {} : { sessionId: session.sessionId }),
    ...(session.sessionName === undefined ? {} : { sessionName: session.sessionName }),
  };
}

function iso(epochMs: number): string {
  return new Date(epochMs).toISOString();
}

function holderOf(sources: LocalE2eSources, lockRunCount: number): { holder: Omit<LocalE2eHolder, "sessionId" | "sessionName">; hasRun: boolean } | undefined {
  const leases = [...(sources.stackRecord?.leases ?? [])].sort((first, second) => first.grantedAt - second.grantedAt);
  const lease = leases[0];
  if (lease !== undefined) {
    const quietSinceMs = Math.max(lease.grantedAt, lease.lastRunEndedAt ?? 0);
    const leaseRunCount = leases.reduce((total, current) => total + (current.activeRuns ?? []).length, 0);
    return {
      holder: {
        checkoutDir: lease.cwd,
        ...(lease.label === undefined ? {} : { label: lease.label }),
        pids: [...new Set([...(lease.holderPids ?? []), ...(lease.activeRuns ?? []).map((run) => run.holderPid)])],
        since: iso(lease.grantedAt),
        quietSince: iso(quietSinceMs),
        runCount: Math.max(leaseRunCount, lockRunCount),
      },
      hasRun: lease.lastRunEndedAt !== undefined,
    };
  }
  const lock = sources.lockState;
  const lockHolder = lock?.holders?.[0];
  if (lockHolder !== undefined) {
    return {
      holder: {
        checkoutDir: lockHolder.sessionKey ?? lockHolder.cwd,
        pids: [...new Set((lock?.holders ?? []).map((holder) => holder.pid))],
        since: iso(lockHolder.acquiredAt),
        quietSince: iso(lockHolder.acquiredAt),
        runCount: lockRunCount,
      },
      hasRun: true,
    };
  }
  if (lock?.sessionHold !== undefined) {
    // Between runs the hold lasts the idle window, so its start is that window before it lapses.
    const heldSinceMs = lock.sessionHold.heldUntil - IDLE_RELEASE_MS;
    return {
      holder: { checkoutDir: lock.sessionHold.sessionKey, pids: [], since: iso(heldSinceMs), quietSince: iso(heldSinceMs), runCount: 0 },
      hasRun: true,
    };
  }
  return undefined;
}

/**
 * Who holds the local E2E slot, since when, whether anything runs under it,
 * and who waits. A holder with nothing running whose quiet time — since its
 * last run, or its grant when it never ran — outlasts the product's idle window
 * is occupying the slot idle. Reads only; nothing here touches the slot.
 *
 * @param isPidAlive - Whether a waiter's process still runs; an exited waiter waits for nothing.
 */
export function observeLocalE2e(
  sources: LocalE2eSources,
  nowMs: number,
  resolveSession: ParticipantSessionResolver,
  isPidAlive: (pid: number) => boolean,
): LocalE2eSnapshot {
  const lockRunCount = (sources.lockState?.holders ?? []).filter((holder) => holder.isAwaitingLogin !== true).length;
  const found = holderOf(sources, lockRunCount);
  const waiters = (sources.lockState?.waiters ?? [])
    .filter((waiter) => isPidAlive(waiter.pid))
    .map((waiter) => withSession({ checkoutDir: waiter.sessionKey ?? waiter.cwd, pids: [waiter.pid] }, resolveSession));
  const queue = (sources.stackRecord?.queue ?? []).map((ticket) =>
    withSession({ checkoutDir: ticket.cwd, ...(ticket.label === undefined ? {} : { label: ticket.label }), pids: [] }, resolveSession),
  );
  const observedAt = iso(nowMs);
  if (found === undefined) {
    return { observedAt: observedAt, activity: LocalE2eActivity.Free, waiters: waiters, queue: queue, queueLength: queue.length, isOccupiedIdle: false };
  }
  const holder = withSession(found.holder, resolveSession) as LocalE2eHolder;
  const activity = holder.runCount > 0 ? LocalE2eActivity.Running : LocalE2eActivity.Idle;
  const idleWindowMs = idleWindowFor(found.hasRun);
  const isOccupiedIdle = activity === LocalE2eActivity.Idle && nowMs - Date.parse(holder.quietSince) > idleWindowMs;
  return {
    observedAt: observedAt,
    activity: activity,
    holder: holder,
    waiters: waiters,
    queue: queue,
    queueLength: queue.length,
    isOccupiedIdle: isOccupiedIdle,
    idleWindowMs: idleWindowMs,
  };
}

/** The key one holding is known by: its checkout and when it took the slot. */
export function holderKeyOf(snapshot: LocalE2eSnapshot): string | undefined {
  return snapshot.holder === undefined ? undefined : `${snapshot.holder.checkoutDir ?? "?"}|${snapshot.holder.since}`;
}

/** How a participant is named in events, findings and status. */
export function participantLabel(participant: LocalE2eParticipant): string {
  const name = participant.sessionName ?? participant.label ?? participant.checkoutDir ?? `pid ${participant.pids.join(",")}`;
  return participant.sessionId === undefined ? name : `${name} [${participant.sessionId.slice(0, 8)}]`;
}

/**
 * The ledger events for how the slot moved since the last tick: acquired,
 * released, changed hands, or a different number waiting.
 *
 * Output shape: `{ state: { holderKey: "c:\\repo|2026-12-30T10:00:00.000Z", waiterCount: 1, queueLength: 2 }, events: [{ kind: "local-e2e-acquired", … }] }`
 */
export function localE2eTransitions(
  previous: LocalE2eLedgerState | undefined,
  snapshot: LocalE2eSnapshot,
  at: string,
): { state: LocalE2eLedgerState; events: WatchEvent[] } {
  const holderKey = holderKeyOf(snapshot);
  const state: LocalE2eLedgerState = {
    ...(holderKey === undefined ? {} : { holderKey: holderKey }),
    waiterCount: snapshot.waiters.length,
    queueLength: snapshot.queueLength,
  };
  const events: WatchEvent[] = [];
  const holderLabel = snapshot.holder === undefined ? "" : participantLabel(snapshot.holder);
  const event = (kind: WatchEventKind, message: string): WatchEvent => ({
    at: at,
    kind: kind,
    subject: "local E2E slot",
    message: message,
    source: WatchEventSource.Tick,
  });
  if (previous?.holderKey === undefined && holderKey !== undefined) {
    events.push(event(WatchEventKind.LocalE2eAcquired, `${holderLabel} took it at ${snapshot.holder?.since}`));
  } else if (previous?.holderKey !== undefined && holderKey === undefined) {
    events.push(event(WatchEventKind.LocalE2eReleased, `released; held by ${previous.holderKey}`));
  } else if (previous?.holderKey !== undefined && holderKey !== previous.holderKey) {
    events.push(event(WatchEventKind.LocalE2eHolderChanged, `${holderLabel} took it at ${snapshot.holder?.since} from ${previous.holderKey}`));
  }
  if (previous !== undefined && (previous.waiterCount !== state.waiterCount || previous.queueLength !== state.queueLength)) {
    events.push(event(WatchEventKind.LocalE2eWaitersChanged, `${state.waiterCount} runs waiting, ${state.queueLength} checkouts queued`));
  }
  return { state: state, events: events };
}

/** The occupied-idle finding, while the holder runs nothing past its window; none otherwise. */
export function localE2eFindings(snapshot: LocalE2eSnapshot, nowMs: number): WatchFinding[] {
  const holder = snapshot.holder;
  if (!snapshot.isOccupiedIdle || holder === undefined) return [];
  const waitingCount = snapshot.waiters.length + snapshot.queueLength;
  return [
    {
      key: `${WatchFindingCode.LocalE2eOccupiedIdle}:${holderKeyOf(snapshot)}`,
      code: WatchFindingCode.LocalE2eOccupiedIdle,
      severity: WATCH_FINDING_SEVERITY[WatchFindingCode.LocalE2eOccupiedIdle],
      subject: "local E2E slot",
      message:
        `${participantLabel(holder)} has held it since ${holder.since} and run nothing for ` +
        `${formatDuration(nowMs - Date.parse(holder.quietSince))} (idle window ${formatDuration(snapshot.idleWindowMs ?? 0)}); ${waitingCount} waiting`,
    },
  ];
}
