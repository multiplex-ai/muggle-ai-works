import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import {
  clearOwnerOfflineNotices,
  composeOwnerOfflineNotice,
  planOwnerOfflineNotices,
  postOwnerOfflineNotices,
} from "../../watch/owner-offline-notice.js";
import {
  OwnerOfflineReason,
  ServiceLoopReportKind,
  WatcherLiveness,
  WatcherRecoveryOutcome,
  WatchEventKind,
  type WatcherRecovery,
  type WatchSlotAssessment,
} from "../../watch/types.js";
import { makeTempDir, scriptedRunner, succeeded, writeSlot } from "./fixtures.js";

const AT = "2026-12-01T12:00:00.000Z";
const RESETS_AT_MS = Date.parse("2026-12-01T15:00:00Z");

function assessmentOf(slotDir: string, slug: string, prNumber: number, ownerSessionId = "owner-1"): WatchSlotAssessment {
  return {
    slug: slug,
    slotDir: slotDir,
    pr: { repo: "o/r", number: prNumber, url: `https://github.com/o/r/pull/${prNumber}` },
    isRegistered: true,
    watcher: WatcherLiveness.Dead,
    ownerSessionId: ownerSessionId,
    isOwnerSessionActive: false,
    isHeardByService: true,
  };
}

function recoveryOf(assessment: WatchSlotAssessment, outcome: WatcherRecoveryOutcome, alsoSlugs: string[] = []): WatcherRecovery {
  return {
    ownerSessionId: assessment.ownerSessionId as string,
    slotSlug: assessment.slug,
    slotDir: assessment.slotDir,
    prNumber: assessment.pr.number,
    reportKind: ServiceLoopReportKind.Event,
    outcome: outcome,
    ...(alsoSlugs.length === 0
      ? {}
      : { otherPendingWakes: alsoSlugs.map((slug) => ({ slotSlug: slug, prNumber: 9, reportKind: ServiceLoopReportKind.Event })) }),
  };
}

function readLastSeen(slotDir: string): Record<string, Record<string, unknown>> {
  return JSON.parse(readFileSync(join(slotDir, "last_seen.json"), "utf-8"));
}

describe("planOwnerOfflineNotices", () => {
  const slotsDir = makeTempDir("owner-offline");
  const csv = assessmentOf(join(slotsDir, "csv"), "csv", 7);
  const billing = assessmentOf(join(slotsDir, "billing"), "billing", 9);

  it("names an ended owner that would not come back, and every slot its wake carried", () => {
    const notices = planOwnerOfflineNotices([recoveryOf(csv, WatcherRecoveryOutcome.TranscriptMissing, ["billing"])], [csv, billing], () => false);
    expect(notices.map((notice) => [notice.slotSlug, notice.reason])).toEqual([
      ["csv", OwnerOfflineReason.Ended],
      ["billing", OwnerOfflineReason.Ended],
    ]);
  });

  it("names a usage-limited owner with the reset time, even while it still runs", () => {
    const notices = planOwnerOfflineNotices([recoveryOf(csv, WatcherRecoveryOutcome.AwaitingUsageLimitReset)], [csv], () => true, RESETS_AT_MS);
    expect(notices).toEqual([{ slotSlug: "csv", slotDir: csv.slotDir, pr: csv.pr, reason: OwnerOfflineReason.UsageLimited, untilMs: RESETS_AT_MS }]);
  });

  it("names nobody for a woken owner, a running one, or a wake still to come", () => {
    expect(planOwnerOfflineNotices([recoveryOf(csv, WatcherRecoveryOutcome.Resumed)], [csv], () => false)).toEqual([]);
    expect(planOwnerOfflineNotices([recoveryOf(csv, WatcherRecoveryOutcome.ResumeFailed)], [csv], () => true)).toEqual([]);
    expect(planOwnerOfflineNotices([recoveryOf(csv, WatcherRecoveryOutcome.DeferredByTickCap)], [csv], () => false)).toEqual([]);
  });
});

describe("composeOwnerOfflineNotice", () => {
  it("states the offline reason and the adopt command, signed with the loop marker", () => {
    const body = composeOwnerOfflineNotice({
      slotSlug: "csv",
      slotDir: "/s/csv",
      pr: { repo: "o/r", number: 7, url: "" },
      reason: OwnerOfflineReason.UsageLimited,
      untilMs: RESETS_AT_MS,
    });
    expect(body).toBe(
      "The Claude Code session that owns this PR is offline (usage-limited until 2026-12-01T15:00:00Z). Open decisions above still apply; " +
        "to take over, run `/muggle-pr-followup adopt csv` in a new session.\n\n" +
        "<!-- muggle-do:bot -->\n🤖 _Posted by `muggle watch` · [Muggle Works](https://github.com/multiplex-ai/muggle-ai-works)_\n",
    );
  });
});

describe("postOwnerOfflineNotices", () => {
  it("posts once, records the comment id beside the entry's other fields, and clears it after a wake", () => {
    const slotsDir = makeTempDir("owner-offline");
    const slotDir = writeSlot(slotsDir, "csv", { lastSeen: { "o/r#7": { lastBodyReviewId: 3 }, "o/r#8": { lastBodyReviewId: 5 } } });
    const csv = assessmentOf(slotDir, "csv", 7);
    const runner = scriptedRunner(() => succeeded("555\n"));
    const notice = { slotSlug: "csv", slotDir: slotDir, pr: csv.pr, reason: OwnerOfflineReason.Ended };

    const events = postOwnerOfflineNotices([notice], runner.runCommand, AT);
    postOwnerOfflineNotices([notice], runner.runCommand, AT);

    expect(runner.calls).toHaveLength(1);
    expect(runner.calls[0].args.slice(0, 4)).toEqual(["api", "--method", "POST", "repos/o/r/issues/7/comments"]);
    expect(events.map((event) => event.kind)).toEqual([WatchEventKind.OwnerOfflineNoticed]);
    expect(readLastSeen(slotDir)).toEqual({
      "o/r#7": { lastBodyReviewId: 3, owner_offline_notice_comment_id: 555 },
      "o/r#8": { lastBodyReviewId: 5 },
    });

    clearOwnerOfflineNotices([recoveryOf(csv, WatcherRecoveryOutcome.Resumed)], [csv]);
    expect(readLastSeen(slotDir)["o/r#7"]).toEqual({ lastBodyReviewId: 3, owner_offline_notice_comment_id: null });
  });

  it("records nothing when the post fails, so the next tick tries again", () => {
    const slotsDir = makeTempDir("owner-offline");
    const slotDir = writeSlot(slotsDir, "csv", { lastSeen: {} });
    const runner = scriptedRunner(() => ({ exitCode: 1, stdout: "" }));
    const notice = { slotSlug: "csv", slotDir: slotDir, pr: assessmentOf(slotDir, "csv", 7).pr, reason: OwnerOfflineReason.Ended };

    expect(postOwnerOfflineNotices([notice], runner.runCommand, AT).map((event) => event.kind)).toEqual([WatchEventKind.OwnerOfflineNoticeFailed]);
    expect(readLastSeen(slotDir)).toEqual({});
  });
});
