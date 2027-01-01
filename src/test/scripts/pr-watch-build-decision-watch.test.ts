import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const toBash = (nativePath: string) => nativePath.replace(/\\/g, "/");

const armPath = toBash(fileURLToPath(new URL("../../../plugin/scripts/pr-watch-arm.sh", import.meta.url)));
const loopPath = toBash(fileURLToPath(new URL("../../../plugin/scripts/pr-watch-loop.sh", import.meta.url)));

let hasBash = false;
try {
  execFileSync("bash", ["-c", "true"], { stdio: "ignore" });
  hasBash = true;
} catch {
  // bash unavailable — the suites below skip
}

// Reads a stub serves before handing the slot's lease to a PID no loop holds, which ends a loop that never reports.
const STATE_READS_BEFORE_SUPERSEDE = 3;
const STATE_READS_FILE = "state-reads";
const UNWINDOWED_LOOP_ENV = { MUGGLE_PR_WATCH_MONITOR_WINDOW: "0", MUGGLE_PR_WATCH_POLL_INTERVAL: "0" };
const WATCHED_DECISION_WATERMARK =
  'REV=0\nCOM=0\nCONV=0\nTHREADS=""\nCIRED=""\nREBASED=""\nBLOCKED_CIDIGEST=""\nREBASE_HELD=""\nDECISIONS="build-after-design:900"\n';

const LIVE_EXPIRY = "2999-01-01T00:00:00Z";
const PAST_EXPIRY = "2000-01-01T00:00:00Z";

// A state line for o/n#1 in `prState`, with one unresolved thread, a red check, a stale-base standing and new review,
// comment and conversation ids — everything an open PR would wake on — plus `decisionTicks` on its decision comments.
const busyStateLine = (prState: string, decisionTicks = ""): string =>
  `${prState}\tHEAD1\tBASE1\tCONFLICTING\t41\t77\tPRRT_1\t0\t1\tci:FAILURE\tci#1\t88\t\t\t\t${decisionTicks}\t\t\n`;

const lastSeenWith = (entry: object): string => JSON.stringify({ "o/n#1": entry });
const watchedLastSeen = (expiresAt: string | null): string =>
  lastSeenWith({
    decisions: { "build-after-design": { state: "open", commentId: 900, blocks: "build-after-design", channel: "pr" } },
    build_decision_watch: { decisions: ["build-after-design"], expires_at: expiresAt },
  });

function stubGh(slot: string, stateLine: string): string {
  const stubDir = mkdtempSync(join(tmpdir(), "pr-watch-gh-"));
  const stateLinePath = join(stubDir, "state.tsv");
  writeFileSync(stateLinePath, stateLine);
  const counterPath = toBash(join(stubDir, STATE_READS_FILE));
  const gh = join(stubDir, "gh");
  writeFileSync(
    gh,
    [
      "#!/usr/bin/env bash",
      'if [ "$1" = "auth" ]; then echo stub-token; exit 0; fi',
      'if [ "$1" = "api" ] && [ "$2" = "graphql" ]; then',
      `  reads=$(( $(cat "${counterPath}" 2>/dev/null || echo 0) + 1 ))`,
      `  echo "$reads" > "${counterPath}"`,
      `  [ "$reads" -ge ${STATE_READS_BEFORE_SUPERSEDE} ] && echo 0 > "${toBash(join(slot, "watch.pid"))}"`,
      `  cat "${toBash(stateLinePath)}"`,
      "  exit 0",
      "fi",
      "echo 5",
      "",
    ].join("\n"),
  );
  chmodSync(gh, 0o755);
  return stubDir;
}

const stateReadsServed = (stubDir: string): number => {
  const counterPath = join(stubDir, STATE_READS_FILE);
  return existsSync(counterPath) ? Number(readFileSync(counterPath, "utf8")) : 0;
};

function runScript(scriptPath: string, slot: string, stubDir: string, extraArgs: string[] = []): string {
  return execFileSync("bash", [scriptPath, "--slot", toBash(slot), "--repo", "o/n", "--pr", "1", "--base", "master", ...extraArgs], {
    env: {
      ...process.env,
      CLAUDE_CODE_SESSION_ID: "owner-session",
      PATH: `${stubDir}${delimiter}${process.env.PATH ?? ""}`,
      ...UNWINDOWED_LOOP_ENV,
    },
    encoding: "utf8",
    timeout: 60_000,
  });
}

// Runs the loop over a slot holding `lastSeenJson` and the watched-decision watermark while the PR reads `stateLine`.
function loopOverMergedSlot(lastSeenJson: string | null, stateLine: string): { slot: string; stdout: string; stateReads: number } {
  const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
  writeFileSync(join(slot, "watch-watermark.env"), WATCHED_DECISION_WATERMARK);
  if (lastSeenJson !== null) writeFileSync(join(slot, "last_seen.json"), lastSeenJson);
  const stubDir = stubGh(slot, stateLine);
  const stdout = runScript(loopPath, slot, stubDir);
  return { slot: slot, stdout: stdout, stateReads: stateReadsServed(stubDir) };
}

const reportLines = (stdout: string): string[] =>
  stdout.split("\n").filter((line) => /^(EVENT|TERMINAL|EXPIRED|WATCH-FAIL) /.test(line));

describe.skipIf(!hasBash)("pr-watch-loop.sh on a merged PR with a build decision watch", () => {
  it("keeps polling a merged PR while its build decision is open, waking on nothing else", () => {
    const { stdout, stateReads } = loopOverMergedSlot(watchedLastSeen(LIVE_EXPIRY), busyStateLine("MERGED"));
    expect(reportLines(stdout)).toEqual([]);
    expect(stateReads).toBe(STATE_READS_BEFORE_SUPERSEDE);
  }, 60_000);

  it("reads a state line the same loop wakes on while the PR is open", () => {
    expect(reportLines(loopOverMergedSlot(watchedLastSeen(LIVE_EXPIRY), busyStateLine("OPEN")).stdout)).not.toEqual([]);
  }, 60_000);

  it("wakes the session with the decision answer once it is ticked", () => {
    const { stdout } = loopOverMergedSlot(watchedLastSeen(LIVE_EXPIRY), busyStateLine("MERGED", "build-after-design:1:100"));
    expect(reportLines(stdout)).toEqual(["EVENT pr=1 decision answered id=build-after-design choice=1"]);
  }, 60_000);

  it("ends with the expired TERMINAL line once the watch outlives its lifetime", () => {
    const { stdout, stateReads } = loopOverMergedSlot(watchedLastSeen(PAST_EXPIRY), busyStateLine("MERGED"));
    expect(reportLines(stdout)).toEqual(["TERMINAL pr=1 state=MERGED build-decision-watch=expired"]);
    expect(stateReads).toBe(1);
  }, 60_000);

  it("ends with the settle TERMINAL line when the slot already recorded the answer", () => {
    const answered = lastSeenWith({
      decisions: { "build-after-design": { state: "answered", choice: 2, commentId: 900, blocks: "build-after-design" } },
      build_decision_watch: { decisions: ["build-after-design"], expires_at: LIVE_EXPIRY },
    });
    expect(reportLines(loopOverMergedSlot(answered, busyStateLine("MERGED")).stdout)).toEqual([
      "TERMINAL pr=1 state=MERGED build-decision-watch=settle",
    ]);
  }, 60_000);

  it("ends a merged PR with no build decision watch on the plain TERMINAL line, as before", () => {
    const { stdout } = loopOverMergedSlot(lastSeenWith({ lastBodyReviewId: 0 }), busyStateLine("MERGED"));
    expect(reportLines(stdout)).toEqual(["TERMINAL pr=1 state=MERGED"]);
  }, 60_000);

  it("ends a closed PR on the plain TERMINAL line even when a watch is recorded", () => {
    const { stdout } = loopOverMergedSlot(watchedLastSeen(LIVE_EXPIRY), busyStateLine("CLOSED"));
    expect(reportLines(stdout)).toEqual(["TERMINAL pr=1 state=CLOSED"]);
  }, 60_000);
});

describe.skipIf(!hasBash)("pr-watch-arm.sh on a merged PR", () => {
  function armMerged(lastSeenJson: string | null, registered = true): { slot: string; stdout: string } {
    const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
    if (lastSeenJson !== null) writeFileSync(join(slot, "last_seen.json"), lastSeenJson);
    if (registered) writeFileSync(join(slot, "watch-registration.json"), '{ "registered_by": "pr-watch-arm" }\n');
    const stubDir = stubGh(slot, busyStateLine("MERGED"));
    return { slot: slot, stdout: runScript(armPath, slot, stubDir, ["--no-exec"]) };
  }

  it("arms a decision-only watch: open decisions in the watermark, nothing due, owned, unregistered", () => {
    const { slot, stdout } = armMerged(watchedLastSeen(LIVE_EXPIRY));
    expect(stdout).toContain("ARMED pr=1");
    const watermark = readFileSync(join(slot, "watch-watermark.env"), "utf8");
    expect(watermark).toContain('DECISIONS="build-after-design:900"\n');
    expect(watermark).toContain('CIRED=""\n');
    expect(readFileSync(join(slot, "watch-due.env"), "utf8")).toBe("");
    expect(JSON.parse(readFileSync(join(slot, "owner.json"), "utf8")).session_id).toBe("owner-session");
    expect(existsSync(join(slot, "watch-registration.json"))).toBe(false);
  }, 60_000);

  it("arms nothing for a merged PR with no build decision watch, leaving its registration alone", () => {
    const { slot, stdout } = armMerged(lastSeenWith({}));
    expect(stdout).toContain("TERMINAL pr=1 state=MERGED — nothing to arm");
    expect(existsSync(join(slot, "watch-watermark.env"))).toBe(false);
    expect(existsSync(join(slot, "watch-registration.json"))).toBe(true);
  }, 60_000);

  it("arms nothing for an expired watch, naming the state for the tick to settle", () => {
    const { stdout } = armMerged(watchedLastSeen(PAST_EXPIRY));
    expect(stdout).toContain("TERMINAL pr=1 state=MERGED build-decision-watch=expired — nothing to arm");
  }, 60_000);
});
