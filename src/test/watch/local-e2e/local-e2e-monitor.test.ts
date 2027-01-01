import { describe, expect, it } from "vitest";
import { FIRST_RUN_WINDOW_MS, IDLE_RELEASE_MS, SERVE_WINDOW_MS } from "../../../../packages/mcps/src/shared/service-stack/service-stack-constants.js";
import { idleWindowFor, localE2eFindings, localE2eTransitions, observeLocalE2e } from "../../../watch/local-e2e/local-e2e-monitor.js";
import { createParticipantSessionResolver } from "../../../watch/local-e2e/participant-sessions.js";
import { LocalE2eActivity, type LocalE2eSources } from "../../../watch/local-e2e/types.js";
import { WatchEventKind, WatchFindingCode, WorkSessionAgent, type WorkSession } from "../../../watch/types.js";

const NOW_MS = Date.parse("2026-12-30T12:00:00Z");
const noSession = () => ({});

function leaseSources(fields: { lastRunEndedAt?: number; grantedAt?: number; activeRuns?: unknown[]; queue?: unknown[]; waiters?: unknown[] }): LocalE2eSources {
  return {
    lockState: { holders: [], holderCwd: "", holderPids: [], acquiredAt: 0, waiters: (fields.waiters ?? []) as never },
    stackRecord: {
      leases: [
        {
          cwd: "C:\\repo\\csv",
          label: "csv export",
          needs: [],
          grantedAt: fields.grantedAt ?? NOW_MS - 30 * 60_000,
          lastSeenAt: NOW_MS,
          ...(fields.lastRunEndedAt === undefined ? {} : { lastRunEndedAt: fields.lastRunEndedAt }),
          activeRuns: (fields.activeRuns ?? []) as never,
          holderPids: [4100],
        },
      ],
      queue: (fields.queue ?? []) as never,
      portFreedAt: {},
    },
  };
}

describe("observeLocalE2e", () => {
  it("uses the product's windows: 2 minutes after a run, serve plus first-run for a lease that never ran", () => {
    expect(idleWindowFor(true)).toBe(IDLE_RELEASE_MS);
    expect(idleWindowFor(false)).toBe(SERVE_WINDOW_MS + FIRST_RUN_WINDOW_MS);
  });

  it("reads a free slot when nothing holds it", () => {
    const snapshot = observeLocalE2e({ lockState: null, stackRecord: null }, NOW_MS, noSession, () => true);
    expect(snapshot).toMatchObject({ activity: LocalE2eActivity.Free, isOccupiedIdle: false, queueLength: 0 });
  });

  it("flags a holder idle past its window, and not one inside it or one running", () => {
    expect(observeLocalE2e(leaseSources({ lastRunEndedAt: NOW_MS - IDLE_RELEASE_MS - 1 }), NOW_MS, noSession, () => true).isOccupiedIdle).toBe(true);
    expect(observeLocalE2e(leaseSources({ lastRunEndedAt: NOW_MS - IDLE_RELEASE_MS + 1_000 }), NOW_MS, noSession, () => true).isOccupiedIdle).toBe(false);
    const neverRan = leaseSources({ grantedAt: NOW_MS - SERVE_WINDOW_MS - FIRST_RUN_WINDOW_MS + 1_000 });
    expect(observeLocalE2e(neverRan, NOW_MS, noSession, () => true).isOccupiedIdle).toBe(false);
    const running = observeLocalE2e(leaseSources({ lastRunEndedAt: NOW_MS - 60 * 60_000, activeRuns: [{ holderPid: 4200 }] }), NOW_MS, noSession, () => true);
    expect(running).toMatchObject({ activity: LocalE2eActivity.Running, isOccupiedIdle: false });
  });

  it("counts only waiters whose process still runs, and lists the queued checkouts", () => {
    const sources = leaseSources({ waiters: [{ cwd: "C:\\repo\\a", pid: 1, lastPolledAt: NOW_MS }, { cwd: "C:\\repo\\b", pid: 2, lastPolledAt: NOW_MS }], queue: [{ cwd: "C:\\repo\\c" }] });
    const snapshot = observeLocalE2e(sources, NOW_MS, noSession, (pid) => pid === 2);
    expect(snapshot.waiters.map((waiter) => waiter.checkoutDir)).toEqual(["C:\\repo\\b"]);
    expect(snapshot.queueLength).toBe(1);
  });
});

describe("localE2eTransitions and findings", () => {
  it("logs acquired, holder changed, waiters changed and released, each once", () => {
    const at = new Date(NOW_MS).toISOString();
    const held = observeLocalE2e(leaseSources({}), NOW_MS, noSession, () => true);
    const first = localE2eTransitions(undefined, held, at);
    expect(first.events.map((event) => event.kind)).toEqual([WatchEventKind.LocalE2eAcquired]);
    expect(localE2eTransitions(first.state, held, at).events).toEqual([]);
    const otherHolder = observeLocalE2e(leaseSources({ grantedAt: NOW_MS - 1_000, queue: [{ cwd: "C:\\repo\\c" }] }), NOW_MS, noSession, () => true);
    expect(localE2eTransitions(first.state, otherHolder, at).events.map((event) => event.kind)).toEqual([
      WatchEventKind.LocalE2eHolderChanged,
      WatchEventKind.LocalE2eWaitersChanged,
    ]);
    const free = observeLocalE2e({ lockState: null, stackRecord: null }, NOW_MS, noSession, () => true);
    expect(localE2eTransitions(first.state, free, at).events.map((event) => event.kind)).toEqual([WatchEventKind.LocalE2eReleased]);
  });

  it("raises the occupied-idle finding under one key for one holding", () => {
    const idle = observeLocalE2e(leaseSources({ lastRunEndedAt: NOW_MS - 10 * 60_000 }), NOW_MS, noSession, () => true);
    const findings = localE2eFindings(idle, NOW_MS);
    expect(findings).toHaveLength(1);
    expect(findings[0].code).toBe(WatchFindingCode.LocalE2eOccupiedIdle);
    expect(localE2eFindings(idle, NOW_MS + 60_000)[0].key).toBe(findings[0].key);
  });
});

describe("createParticipantSessionResolver", () => {
  const session = (sessionId: string, fields: Partial<WorkSession>): WorkSession => ({ agent: WorkSessionAgent.Claude, sessionId: sessionId, name: `${sessionId} name`, ...fields });

  it("names the holder by its process ancestry, then its checkout, then the job that worked there", () => {
    const resolve = createParticipantSessionResolver(
      [session("by-pid", { pid: 10 }), session("by-cwd", { cwd: "C:/repo/csv/" })],
      [{ pid: 4100, parentPid: 4000, executableName: "node", commandLine: "" }, { pid: 4000, parentPid: 10, executableName: "node", commandLine: "" }],
      [{ shortId: "job1", sessionId: "by-job", name: "job name", worktreePath: "C:\\repo\\job", pullRequestUrls: [] }],
    );
    expect(resolve({ pids: [4100], checkoutDir: "C:\\repo\\csv" })).toEqual({ sessionId: "by-pid", sessionName: "by-pid name" });
    expect(resolve({ pids: [], checkoutDir: "C:\\repo\\csv" })).toEqual({ sessionId: "by-cwd", sessionName: "by-cwd name" });
    expect(resolve({ pids: [], checkoutDir: "c:\\REPO\\job" })).toEqual({ sessionId: "by-job", sessionName: "job name" });
    expect(resolve({ pids: [], checkoutDir: "C:\\elsewhere" })).toEqual({});
  });
});
