import { describe, expect, it } from "vitest";
import { resolvePostMergeWatch } from "../../pr-watch/buildDecisionWatch.js";
import { runPrWatchVerdictCommand } from "../../pr-watch/verdictCommand.js";
import { PostMergeWatchState, type LastSeenPrEntry, type WatchPreferences } from "../../pr-watch/types.js";

const NOW_EPOCH_SECONDS = Date.parse("2027-01-02T00:00:00Z") / 1000;
const LATER = "2027-01-08T00:00:00Z";
const EARLIER = "2027-01-01T00:00:00Z";

const openBuildDecision = { state: "open", commentId: 900, blocks: "build-after-design" };
const watchedEntry = (expiresAt: unknown, decisions: object = { "build-after-design": openBuildDecision }): LastSeenPrEntry => ({
  decisions: decisions as LastSeenPrEntry["decisions"],
  build_decision_watch: { decisions: ["build-after-design"], expires_at: expiresAt },
});

describe("resolvePostMergeWatch", () => {
  it("keeps polling a merged PR while its build decision is open and the watch is live", () => {
    expect(resolvePostMergeWatch(watchedEntry(LATER), NOW_EPOCH_SECONDS)).toEqual({ state: PostMergeWatchState.Polling });
  });

  it("keeps polling an unbounded watch, which watcherLifetime=never writes as a null expiry", () => {
    expect(resolvePostMergeWatch(watchedEntry(null), NOW_EPOCH_SECONDS).state).toBe(PostMergeWatchState.Polling);
  });

  it("settles a decision answered with Start the build, naming its id and choice", () => {
    const entry = watchedEntry(LATER, { "build-after-design": { ...openBuildDecision, state: "answered", choice: 1 } });
    expect(resolvePostMergeWatch(entry, NOW_EPOCH_SECONDS)).toEqual({
      state: PostMergeWatchState.Settle,
      decisionId: "build-after-design",
      choice: "1",
    });
  });

  it("settles a decision answered with Do not build", () => {
    const entry = watchedEntry(LATER, { "build-after-design": { ...openBuildDecision, state: "answered", choice: 2 } });
    expect(resolvePostMergeWatch(entry, NOW_EPOCH_SECONDS)).toMatchObject({ state: PostMergeWatchState.Settle, choice: "2" });
  });

  it("spells a free-text answer as other", () => {
    const entry = watchedEntry(LATER, { "build-after-design": { ...openBuildDecision, state: "answered", choice: null } });
    expect(resolvePostMergeWatch(entry, NOW_EPOCH_SECONDS).choice).toBe("other");
  });

  it("settles an answer that landed after expiry rather than discarding it", () => {
    const entry = watchedEntry(EARLIER, { "build-after-design": { ...openBuildDecision, state: "answered", choice: 1 } });
    expect(resolvePostMergeWatch(entry, NOW_EPOCH_SECONDS).state).toBe(PostMergeWatchState.Settle);
  });

  it("expires once expires_at passes with no answer", () => {
    expect(resolvePostMergeWatch(watchedEntry(EARLIER), NOW_EPOCH_SECONDS)).toEqual({ state: PostMergeWatchState.Expired });
  });

  it("reads an absent or unreadable expiry as passed, so a malformed watch cannot hold a merged slot open", () => {
    expect(resolvePostMergeWatch(watchedEntry(undefined), NOW_EPOCH_SECONDS).state).toBe(PostMergeWatchState.Expired);
    expect(resolvePostMergeWatch(watchedEntry("next week"), NOW_EPOCH_SECONDS).state).toBe(PostMergeWatchState.Expired);
  });

  it("is none for a merged PR with no build decision watch, which ends its watch as today", () => {
    expect(resolvePostMergeWatch({ decisions: { "build-after-design": openBuildDecision } }, NOW_EPOCH_SECONDS)).toEqual({
      state: PostMergeWatchState.None,
    });
  });

  it("is none once cleanup has settled every listed decision", () => {
    const entry = { build_decision_watch: { decisions: [], expires_at: LATER } };
    expect(resolvePostMergeWatch(entry, NOW_EPOCH_SECONDS).state).toBe(PostMergeWatchState.None);
  });

  it("dispatches the first settled decision in list order and ignores ids a watermark cannot carry", () => {
    const entry: LastSeenPrEntry = {
      decisions: {
        "build-after-design": openBuildDecision,
        "build-after-design-2": { ...openBuildDecision, state: "defaulted", choice: 1 },
      } as LastSeenPrEntry["decisions"],
      build_decision_watch: { decisions: ["bad id,x", "build-after-design", "build-after-design-2"], expires_at: LATER },
    };
    expect(resolvePostMergeWatch(entry, NOW_EPOCH_SECONDS)).toMatchObject({
      state: PostMergeWatchState.Settle,
      decisionId: "build-after-design-2",
    });
  });
});

describe("pr-watch-verdict post-merge-watch", () => {
  const preferences = (): WatchPreferences => ({ autoRebase: "always", maxCatchUpRebases: 20 });
  const run = (entry: object) =>
    runPrWatchVerdictCommand(["post-merge-watch", "--pr-key", "o/r#7"], JSON.stringify({ "o/r#7": entry }), preferences, NOW_EPOCH_SECONDS);

  it("prints polling with empty decision fields", () => {
    expect(run(watchedEntry(LATER))).toEqual({
      stdout: "POST_MERGE_WATCH=polling\nBUILD_DECISION=\nBUILD_DECISION_CHOICE=\n",
      stderr: "",
      exitCode: 0,
    });
  });

  it("prints the decision to dispatch on settle", () => {
    const entry = watchedEntry(LATER, { "build-after-design": { ...openBuildDecision, state: "answered", choice: 2 } });
    expect(run(entry).stdout).toBe("POST_MERGE_WATCH=settle\nBUILD_DECISION=build-after-design\nBUILD_DECISION_CHOICE=2\n");
  });

  it("prints none for a slot with nothing watched, needing no head or rebase flags", () => {
    expect(run({}).stdout).toBe("POST_MERGE_WATCH=none\nBUILD_DECISION=\nBUILD_DECISION_CHOICE=\n");
  });
});
