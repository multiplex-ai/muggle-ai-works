import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES } from "../../../../packages/mcps/src/shared/preferences-constants.js";
import { BYTES_PER_GB } from "../../../memory-wait/constants.js";
import { resolveCapabilityStates } from "../../../watch/capabilities/capability-switches.js";
import { PullRequestArmAction, ReapedWorkWakeAction } from "../../../watch/capabilities/types.js";
import { LocalE2eActivity } from "../../../watch/local-e2e/types.js";
import { renderWatchStatus } from "../../../watch/render.js";
import { ReloadAction, WatchEventSource, type WatchSnapshot } from "../../../watch/types.js";

const NOW_MS = Date.parse("2026-12-30T12:00:00Z");

function baseSnapshot(): WatchSnapshot {
  return { takenAt: new Date(NOW_MS).toISOString(), sessions: [], processes: [], slots: [], coverage: [], closedOutSlugs: [], findings: [], recoveries: [] };
}

describe("muggle watch status capability sections", () => {
  it("adds nothing to a snapshot an earlier release wrote", () => {
    expect(renderWatchStatus(baseSnapshot(), NOW_MS)).not.toContain("Capabilities:");
  });

  it("shows each switch, the passes that ran, and the local E2E slot", () => {
    const snapshot: WatchSnapshot = {
      ...baseSnapshot(),
      capabilities: resolveCapabilityStates(DEFAULT_PREFERENCES),
      freeMemoryBytes: 6 * BYTES_PER_GB,
      keptDownSessions: [{ sessionRef: "6f573971", heldAt: "", heldBy: WatchEventSource.Cli }],
      restoreSessions: {
        decisions: [{ sessionId: "offline-session-a", shortId: "offline-", name: "csv", action: ReloadAction.Respawn, reason: "offline (done)" }],
        respawnedSessionIds: ["offline-session-a"],
        failedSessionIds: [],
        untrustedSessionIds: [],
      },
      armPullRequests: {
        isListingAvailable: true,
        decisions: [{ repo: "o/r", number: 8, url: "https://github.com/o/r/pull/8", action: PullRequestArmAction.NoOwner, reason: "no session mentions it" }],
      },
      reapedWork: {
        freeMemoryBytes: 1.5 * BYTES_PER_GB,
        decisions: [{ sessionId: "reaped-session1", action: ReapedWorkWakeAction.WaitForMemory, reason: "npm run dev — free memory 1.5 GB below 2 GB", noticeKey: "b8k2" }],
      },
      localE2e: {
        observedAt: new Date(NOW_MS).toISOString(),
        activity: LocalE2eActivity.Idle,
        holder: { label: "csv export", pids: [], since: "2026-12-30T11:30:00.000Z", quietSince: "2026-12-30T11:50:00.000Z", runCount: 0 },
        waiters: [],
        queue: [{ checkoutDir: "C:\\repo\\other", pids: [] }],
        queueLength: 1,
        isOccupiedIdle: true,
        idleWindowMs: 120_000,
      },
    };
    const text = renderWatchStatus(snapshot, NOW_MS);
    expect(text).toContain("Capabilities:");
    expect(text).toMatch(/on {3}Relink Remote Control +watchRelinkRemoteControl=always/);
    expect(text).toMatch(/off {2}Restore offline sessions +watchRestoreSessions=ask/);
    expect(text).toContain("kept down: 6f573971");
    expect(text).toContain("Offline sessions: 1 restarted");
    expect(text).toContain("Unwatched pull requests: 0 armed, 0 failed, 1 without an owner");
    expect(text).toContain("Reaped work: 0 woken, 1 waiting for memory");
    expect(text).toContain("Local E2E: held by csv export since 2026-12-30T11:30:00.000Z, idle, idle 10m");
    expect(text).toContain("occupied idle; 0 runs waiting, 1 checkouts queued");
    expect(text).toContain("muggle watch audit");
  });
});
