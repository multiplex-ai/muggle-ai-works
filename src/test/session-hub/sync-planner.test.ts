import { describe, expect, it } from "vitest";
import { planSessionSync, prefixDigest } from "../../session-hub/collector/sync-planner.js";
import { SEGMENT_MAX_PLAINTEXT_BYTES } from "../../session-hub/constants.js";
import { readHarnessSession } from "../../session-hub/neutral-form/read-session.js";
import { HarnessKind, SyncOutcome, TurnRole, type CollectedSession, type SourceSyncRecord } from "../../session-hub/types.js";
import { readSessionHubFixture } from "./fixtures.js";

const collected = (): CollectedSession => readHarnessSession(HarnessKind.Codex, "/s/rollout.jsonl", readSessionHubFixture("codex-rollout.jsonl"));

function recordAfter(session: CollectedSession, segmentCount: number, revision = 1): SourceSyncRecord {
  return {
    archiveSessionId: "archive-1",
    revision: revision,
    uploadedTurnCount: session.session.turns.length,
    uploadedNativeLineCount: session.nativeLines.length,
    uploadedSegmentCount: segmentCount,
    turnsDigest: prefixDigest(session.session.turns, session.session.turns.length),
    nativeDigest: prefixDigest(session.nativeLines, session.nativeLines.length),
    fileSize: 0,
    fileModifiedMs: 0,
  };
}

describe("planSessionSync", () => {
  it("sends the whole session as revision 1 the first time", () => {
    const plan = planSessionSync(undefined, collected());

    expect(plan.outcome).toBe(SyncOutcome.Replaced);
    expect(plan.revision).toBe(1);
    expect(plan.segments).toHaveLength(1);
    expect(plan.segments[0]).toMatchObject({ firstTurnIndex: 0, firstNativeLineIndex: 0 });
    expect(plan.segments[0]!.turns).toHaveLength(4);
  });

  it("sends nothing when nothing changed", () => {
    const session = collected();

    expect(planSessionSync(recordAfter(session, 1), session)).toEqual({ outcome: SyncOutcome.Unchanged, revision: 1, segments: [] });
  });

  it("sends only the appended turns and lines of a live session", () => {
    const before = collected();
    const after: CollectedSession = {
      session: { ...before.session, turns: [...before.session.turns, { role: TurnRole.User, text: "One more thing", timestamp: null, toolCallCount: 0 }] },
      nativeLines: [...before.nativeLines, '{"type":"response_item"}'],
    };

    const plan = planSessionSync(recordAfter(before, 1), after);

    expect(plan.outcome).toBe(SyncOutcome.Appended);
    expect(plan.revision).toBe(1);
    expect(plan.segments[0]).toMatchObject({ firstTurnIndex: 4, firstNativeLineIndex: before.nativeLines.length });
    expect(plan.segments[0]!.turns.map((turn) => turn.text)).toEqual(["One more thing"]);
  });

  it("replaces the session under the next revision when its uploaded prefix was rewritten", () => {
    const before = collected();
    const rewound: CollectedSession = { ...before, session: { ...before.session, turns: before.session.turns.slice(0, 2).concat([{ role: TurnRole.User, text: "A different path", timestamp: null, toolCallCount: 0 }]) } };

    const plan = planSessionSync(recordAfter(before, 1, 3), rewound);

    expect(plan.outcome).toBe(SyncOutcome.Replaced);
    expect(plan.revision).toBe(4);
    expect(plan.segments[0]!.firstTurnIndex).toBe(0);
  });

  it("splits a large session across segments that each fit the archive, in order", () => {
    const base = collected();
    const longText = "x".repeat(60 * 1024);
    const large: CollectedSession = {
      session: { ...base.session, turns: Array.from({ length: 24 }, (_, index) => ({ role: index % 2 === 0 ? TurnRole.User : TurnRole.Assistant, text: longText, timestamp: null, toolCallCount: 0 })) },
      nativeLines: [],
    };

    const plan = planSessionSync(undefined, large);

    expect(plan.segments.length).toBeGreaterThan(1);
    expect(plan.segments.every((segment) => Buffer.byteLength(JSON.stringify(segment)) < SEGMENT_MAX_PLAINTEXT_BYTES)).toBe(true);
    expect(plan.segments.map((segment) => segment.firstTurnIndex)).toEqual(plan.segments.map((_, index) => plan.segments.slice(0, index).reduce((total, segment) => total + segment.turns.length, 0)));
  });

  it("cuts one oversized record's long strings so it still parses and still fits", () => {
    const base = collected();
    const hugeLine = JSON.stringify({ type: "response_item", payload: { output: "y".repeat(SEGMENT_MAX_PLAINTEXT_BYTES * 2) } });

    const plan = planSessionSync(undefined, { ...base, nativeLines: [hugeLine] });
    const keptLine = plan.segments[0]!.nativeLines[0]!;

    expect(Buffer.byteLength(keptLine)).toBeLessThan(SEGMENT_MAX_PLAINTEXT_BYTES);
    expect(JSON.parse(keptLine).payload.output).toContain("[cut to fit the archive]");
  });
});
