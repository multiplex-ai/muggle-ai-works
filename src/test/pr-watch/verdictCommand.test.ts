import { describe, expect, it } from "vitest";
import { spawnSync } from "child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { fileURLToPath } from "url";
import { USAGE_EXIT_CODE } from "../../pr-watch/constants.js";
import { parseVerdictArguments, runPrWatchVerdictCommand } from "../../pr-watch/verdictCommand.js";
import { WatchTickVerdict, type WatchPreferences } from "../../pr-watch/types.js";

const SHIPPED_BUNDLE = fileURLToPath(new URL("../../../plugin/scripts/pr-watch-verdict.mjs", import.meta.url));
const TICK_CONTRACT = fileURLToPath(new URL("../../../plugin/skills/muggle-pr-followup/contract.md", import.meta.url));

const preferences = (): WatchPreferences => ({ autoRebase: "always", maxCatchUpRebases: 20 });
const lastSeen = (entry: object): string => JSON.stringify({ "o/r#7": entry });
const tickArgs = (rebaseDue: string, ci: string): string[] => [
  "tick",
  "--pr-key",
  "o/r#7",
  "--head",
  "h1",
  "--rebase-key",
  "h1..b1",
  "--rebase-due",
  rebaseDue,
  "--ci",
  ci,
];

describe("parseVerdictArguments", () => {
  it("pairs each flag with its value and reads a bare flag as empty", () => {
    expect(parseVerdictArguments(["--pr-key", "o/r#7", "--head", "--ci", "red"])).toEqual({
      "pr-key": "o/r#7",
      head: "",
      ci: "red",
    });
  });
});

describe("runPrWatchVerdictCommand", () => {
  it("arm-floors reports the attempts recorded for this key and head", () => {
    const outcome = runPrWatchVerdictCommand(
      ["arm-floors", "--pr-key", "o/r#7", "--head", "h1", "--rebase-key", "h1..b1"],
      lastSeen({ conflict_resolve_attempts: { "h1..b1": 1 }, conflict_escalated_keys: ["h1..b1"], ci_escalated_shas: ["h1"] }),
      preferences,
    );
    expect(outcome).toEqual({
      stdout:
        "REBASE_ATTEMPTED=1\nCI_SETTLED=0\nBLOCKED_CIDIGEST=\nCI_RETRY_AT=\nREBASE_BUDGET_EXHAUSTED=0\n" +
        "UNHANDLED_REVIEW_IDS=\nUNHANDLED_CONVERSATION_IDS=\nREVIEW_FLOOR_CEILING=\nCOMMENT_FLOOR_CEILING=\nCONVERSATION_FLOOR_CEILING=\n" +
        "FORWARD_HOLD=0\nOPEN_DECISIONS=\nOPEN_DOC_DECISIONS=\nOPEN_TICKET_DECISIONS=\n",
      stderr: "",
      exitCode: 0,
    });
  });

  it("arm-floors reports a spent catch-up rebase budget against the resolved cap", () => {
    const armFloors = ["arm-floors", "--pr-key", "o/r#7", "--head", "h1", "--rebase-key", "h1..b1"];
    const spent = lastSeen({ catch_up_rebases: 20 });
    expect(runPrWatchVerdictCommand(armFloors, spent, preferences).stdout).toContain("REBASE_BUDGET_EXHAUSTED=1\n");
    expect(
      runPrWatchVerdictCommand(armFloors, spent, () => ({ autoRebase: "always", maxCatchUpRebases: 25 })).stdout,
    ).toContain("REBASE_BUDGET_EXHAUSTED=0\n");
  });

  it("arm-floors reports the feedback last_seen.json does not record as handled", () => {
    const outcome = runPrWatchVerdictCommand(
      [
        "arm-floors",
        "--pr-key",
        "o/r#7",
        "--head",
        "h1",
        "--rebase-key",
        "h1..b1",
        "--body-reviews",
        "41",
        "--conversation-comments",
        "6809364360",
        "--unanswered-threads",
        "112:57,not-an-id:3",
      ],
      lastSeen({ lastBodyReviewId: 0, lastConversationCommentId: 0 }),
      preferences,
    );
    expect(outcome.stdout).toContain(
      "UNHANDLED_REVIEW_IDS=41 57\nUNHANDLED_CONVERSATION_IDS=6809364360\n" +
        "REVIEW_FLOOR_CEILING=40\nCOMMENT_FLOOR_CEILING=111\nCONVERSATION_FLOOR_CEILING=6809364359\n",
    );
  });

  it("arm-floors reports the forward-stages hold and the open decisions the loop can watch", () => {
    const outcome = runPrWatchVerdictCommand(
      ["arm-floors", "--pr-key", "o/r#7", "--head", "h1", "--rebase-key", "h1..b1"],
      lastSeen({
        forward_stages_in_flight: true,
        decisions: {
          "rebase-budget": { state: "open", commentId: 6809364411 },
          "e2e-repair": { state: "open", commentId: 6809364360 },
          "fix-ci": { state: "answered", commentId: 6809364300 },
          "not posted": { state: "open", commentId: 6809364500 },
          unposted: { state: "open", commentId: null },
          "spec-q": { state: "open", commentId: 0, channel: "spec", documentPath: "docs/specs/retry.md" },
          "spec-comma": { state: "open", commentId: 0, channel: "spec", documentPath: "docs/a,b.md" },
          "spec-unpathed": { state: "open", commentId: 0, channel: "spec" },
          "spec-done": { state: "answered", commentId: 0, channel: "spec", documentPath: "docs/specs/retry.md" },
          "chat-q": { state: "open", commentId: 6809364600, channel: "chat" },
        },
      }),
      preferences,
    );
    expect(outcome.stdout).toContain(
      "FORWARD_HOLD=1\nOPEN_DECISIONS=e2e-repair:6809364360,rebase-budget:6809364411\nOPEN_DOC_DECISIONS=spec-q:docs/specs/retry.md\n",
    );
  });

  it("arm-floors lists only the open ticket decisions the loop can poll", () => {
    const ticketRecord = (overrides: object): object => ({
      state: "open",
      commentId: 0,
      channel: "ticket",
      ticketIssueId: "8d1f0c2e-3a4b-4c5d-9e6f-7a8b9c0d1e2f",
      ticketCommentId: "comment-1",
      ...overrides,
    });
    const outcome = runPrWatchVerdictCommand(
      ["arm-floors", "--pr-key", "o/r#7", "--head", "h1", "--rebase-key", "h1..b1"],
      lastSeen({
        decisions: {
          "ticket-b": ticketRecord({ ticketIssueId: "0a1b2c3d-0000-4000-8000-000000000002", ticketCommentId: "comment-2" }),
          "ticket-a": ticketRecord({}),
          "ticket-done": ticketRecord({ state: "answered" }),
          "ticket-unposted": ticketRecord({ ticketCommentId: null }),
          "ticket-no-issue": ticketRecord({ ticketIssueId: null }),
          "ticket-odd-issue": ticketRecord({ ticketIssueId: "a,b" }),
          "ticket id": ticketRecord({}),
          "pr-q": { state: "open", commentId: 500 },
          "spec-q": { state: "open", commentId: 0, channel: "spec", documentPath: "docs/specs/retry.md" },
        },
      }),
      preferences,
    );
    expect(outcome.stdout).toContain(
      "OPEN_DECISIONS=pr-q:500\nOPEN_DOC_DECISIONS=spec-q:docs/specs/retry.md\n" +
        "OPEN_TICKET_DECISIONS=ticket-a:8d1f0c2e-3a4b-4c5d-9e6f-7a8b9c0d1e2f,ticket-b:0a1b2c3d-0000-4000-8000-000000000002\n",
    );
  });

  it("tick prints the verdict", () => {
    expect(runPrWatchVerdictCommand(tickArgs("yes", "green"), lastSeen({}), preferences).stdout).toBe(
      `VERDICT=${WatchTickVerdict.DispatchRebase}\n`,
    );
    expect(runPrWatchVerdictCommand(tickArgs("no", "red"), "", preferences).stdout).toBe(
      `VERDICT=${WatchTickVerdict.DispatchFixCi}\n`,
    );
  });

  it("re-dispatches fix-ci on an escalated head once its repair wait runs out, and hands arm-floors the retry time", () => {
    const nowEpochSeconds = Date.parse("2026-11-16T09:00:00Z") / 1000;
    const waiting = lastSeen({
      ci_escalated_shas: ["h1"],
      ci_fix_attempts: { h1: 1 },
      ci_wait: { head_sha: "h1", reason: "Anthropic usage limit", retry_at: "2026-11-16T08:00:00Z" },
    });
    expect(runPrWatchVerdictCommand(tickArgs("no", "red"), waiting, preferences, nowEpochSeconds).stdout).toBe(
      `VERDICT=${WatchTickVerdict.DispatchFixCi}\n`,
    );
    expect(
      runPrWatchVerdictCommand(
        ["arm-floors", "--pr-key", "o/r#7", "--head", "h1", "--rebase-key", "h1..b1"],
        waiting,
        preferences,
        nowEpochSeconds,
      ).stdout,
    ).toContain(`CI_SETTLED=0\nBLOCKED_CIDIGEST=\nCI_RETRY_AT=${nowEpochSeconds - 3600}\n`);
  });

  it("refuses a malformed invocation rather than guessing a verdict", () => {
    for (const commandLine of [
      ["tick", "--head", "h1"],
      tickArgs("yes", "purple"),
      ["tick", "--pr-key", "o/r#7", "--ci", "red"],
      ["unknown", "--pr-key", "o/r#7"],
    ]) {
      const outcome = runPrWatchVerdictCommand(commandLine, "", preferences);
      expect(outcome.exitCode).toBe(USAGE_EXIT_CODE);
      expect(outcome.stdout).toBe("");
      expect(outcome.stderr).toContain("usage:");
    }
  });
});

// The arm script and the tick run the committed bundle, not the source.
describe("the shipped pr-watch-verdict.mjs", () => {
  it("reads last_seen.json from stdin and prints the verdict", () => {
    const run = spawnSync(process.execPath, [SHIPPED_BUNDLE, ...tickArgs("yes", "green")], {
      input: lastSeen({ conflict_escalated_keys: ["h1..b1"] }),
      encoding: "utf-8",
      windowsHide: true,
    });
    expect(run.status).toBe(0);
    expect(run.stdout).toBe(`VERDICT=${WatchTickVerdict.DispatchRebase}\n`);
  });

  it.each([
    [{ forward_stages_in_flight: true }, "FORWARD_HOLD=1\n"],
    [{ forward_stages_in_flight: false }, "FORWARD_HOLD=0\n"],
    [{ lastBodyReviewId: 0 }, "FORWARD_HOLD=0\n"],
  ])("forward-hold reads the hold from last_seen.json %j", (entry, expectedStdout) => {
    const run = spawnSync(process.execPath, [SHIPPED_BUNDLE, "forward-hold", "--pr-key", "o/r#7"], {
      input: lastSeen(entry),
      encoding: "utf-8",
      windowsHide: true,
    });
    expect(run.status).toBe(0);
    expect(run.stdout).toBe(expectedStdout);
  });

  it("forward-hold reads another PR's hold as not held", () => {
    const run = spawnSync(process.execPath, [SHIPPED_BUNDLE, "forward-hold", "--pr-key", "o/r#8"], {
      input: lastSeen({ forward_stages_in_flight: true }),
      encoding: "utf-8",
      windowsHide: true,
    });
    expect(run.stdout).toBe("FORWARD_HOLD=0\n");
  });

  it("ticket-answers prints why, never the key, and exits 0 when LINEAR_API_KEY is not set", () => {
    const slot = mkdtempSync(join(tmpdir(), "ticket-answers-slot-"));
    writeFileSync(
      join(slot, "last_seen.json"),
      lastSeen({
        decisions: {
          d1: { state: "open", commentId: 0, channel: "ticket", ticketIssueId: "issue-1", ticketCommentId: "comment-1", options: ["a", "b"] },
        },
      }),
    );
    const run = spawnSync(process.execPath, [SHIPPED_BUNDLE, "ticket-answers", "--slot", slot, "--pr-key", "o/r#7"], {
      env: { ...process.env, LINEAR_API_KEY: "" },
      encoding: "utf-8",
      windowsHide: true,
    });
    expect(run.status).toBe(0);
    expect(run.stdout).toBe("ERROR LINEAR_API_KEY is not set where this agent runs\n");
  });

  it("treats empty stdin as nothing recorded", () => {
    const run = spawnSync(
      process.execPath,
      [SHIPPED_BUNDLE, "arm-floors", "--pr-key", "o/r#7", "--head", "h1", "--rebase-key", "h1..b1"],
      { input: "", encoding: "utf-8", windowsHide: true },
    );
    expect(run.stdout).toBe(
      "REBASE_ATTEMPTED=0\nCI_SETTLED=0\nBLOCKED_CIDIGEST=\nCI_RETRY_AT=\nREBASE_BUDGET_EXHAUSTED=0\n" +
        "UNHANDLED_REVIEW_IDS=\nUNHANDLED_CONVERSATION_IDS=\nREVIEW_FLOOR_CEILING=\nCOMMENT_FLOOR_CEILING=\nCONVERSATION_FLOOR_CEILING=\n" +
        "FORWARD_HOLD=0\nOPEN_DECISIONS=\nOPEN_DOC_DECISIONS=\nOPEN_TICKET_DECISIONS=\n",
    );
  });
});

// The tick is prose a model follows; every verdict the script can print needs a
// branch there, or the model improvises one.
describe("contract.md follows the verdict script", () => {
  const contract = readFileSync(TICK_CONTRACT, "utf-8");

  it("runs the script for Steps 5-7", () => {
    expect(contract).toContain("pr-watch-verdict.mjs");
    expect(contract).toMatch(/pr-watch-verdict\.mjs"? tick/);
  });

  it.each(Object.values(WatchTickVerdict))("names what to do on %s", (verdict) => {
    expect(contract).toContain(`\`${verdict}\``);
  });
});
