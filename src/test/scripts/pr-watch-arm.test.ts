import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { detectPrTerminal } from "../../guardrails/prTerminal.js";
import { OwedWatchWorkKind, PrTerminalVerdict } from "../../guardrails/types.js";
import { owedWorkInSlot } from "../../guardrails/watchFollowThrough.js";
import { WATCH_QOS_LEDGER_ENV_VAR } from "../../watch-qos/constants.js";
import { WatchQosDetector, WatchQosSignal, type WatchQosLedgerRecord } from "../../watch-qos/types.js";

const toBash = (p: string) => p.replace(/\\/g, "/");

const armPath = toBash(fileURLToPath(new URL("../../../plugin/scripts/pr-watch-arm.sh", import.meta.url)));
const loopPath = toBash(fileURLToPath(new URL("../../../plugin/scripts/pr-watch-loop.sh", import.meta.url)));
const guardsPath = toBash(
  fileURLToPath(new URL("../../../plugin/scripts/pr-watch-guards.sh", import.meta.url)),
);

let hasBash = false;
try {
  execFileSync("bash", ["-c", "true"], { stdio: "ignore" });
  hasBash = true;
} catch {
  // bash unavailable — the suite below skips
}

let hasJq = false;
try {
  execFileSync("jq", ["--version"], { stdio: "ignore" });
  hasJq = true;
} catch {
  // jq unavailable — the suites that run the real projection skip
}

// Runs the arm script and returns its exit status. Only argument handling is
// exercised here: everything past validation needs a live PR.
function runArm(args: string[]): number {
  try {
    execFileSync("bash", [armPath, ...args], { stdio: "ignore" });
    return 0;
  } catch (e: unknown) {
    return (e as { status?: number }).status ?? 1;
  }
}

describe.skipIf(!hasBash)("pr-watch-arm.sh arguments", () => {
  it("refuses to run with no arguments", () => {
    expect(runArm([])).toBe(2);
  });

  it("refuses a partial slot specification", () => {
    expect(runArm(["--slot", "/tmp/whatever", "--repo", "owner/name"])).toBe(2);
  });

  it("rejects an unknown flag rather than ignoring it", () => {
    expect(
      runArm(["--slot", "/tmp/x", "--repo", "o/n", "--pr", "1", "--base", "master", "--wat"]),
    ).toBe(2);
  });
});

describe.skipIf(!hasBash)("pr-watch-arm.sh contract", () => {
  const body = readFileSync(armPath, "utf8");

  // The whole point of the script: the three arming steps cannot be performed
  // separately, because performing them separately is how the watermark got
  // dropped and the watch became a silent no-op.
  it("seeds every watermark key the loop reads", () => {
    ["REV=", "COM=", "CONV=", "THREADS=", "CIRED=", "REBASED=", "BLOCKED_CIDIGEST=", "REBASE_HELD=", "CI_RETRY_AT=", "DECISIONS=", "DOC_DECISIONS=", "TICKET_DECISIONS="].forEach((key) => {
      expect(body).toContain(key);
    });
  });

  it("writes the watermark into the slot", () => {
    expect(body).toContain("watch-watermark.env");
  });

  it("hands over to the loop rather than reimplementing it", () => {
    expect(body).toContain("pr-watch-loop.sh");
    expect(body).toContain("exec bash");
  });

  // A merged or closed PR has nothing to watch, and arming one would leave a
  // slot that never terminates because its first fetch already passed.
  it("stops on a terminal PR instead of arming", () => {
    expect(body).toContain("TERMINAL pr=");
  });

  // Seeding floors from a failed read would mark the entire backlog as seen.
  it("refuses to seed floors it could not read", () => {
    expect(body).toContain("ARM-FAIL");
  });
});

// State reads a watch test's stub serves before it hands the slot's lease to
// another PID, which the loop obeys at the top of its next iteration: for a bare
// loop, one poll to wake and one to show it does not wake again. A loop left to
// its monitor window polls as often as the machine allows — not once, when a
// loaded box spends a short window starting up — so these tests end it on the
// lease instead and count the reads it made.
const STATE_READS_BEFORE_SUPERSEDE = 2;
const STATE_READS_FILE = "state-reads";
// No window and no pause, so the lease hand-over alone ends the loop.
const UNWINDOWED_LOOP_ENV = { MUGGLE_PR_WATCH_MONITOR_WINDOW: "0", MUGGLE_PR_WATCH_POLL_INTERVAL: "0" };

// Bash for one stub state read: counts it in `stubDir` and, from the
// STATE_READS_BEFORE_SUPERSEDE-th on, writes a PID no loop holds into `slot`'s lease.
function supersedeAfterStateReads(stubDir: string, slot: string): string[] {
  const counterPath = toBash(join(stubDir, STATE_READS_FILE));
  return [
    `  reads=$(( $(cat "${counterPath}" 2>/dev/null || echo 0) + 1 ))`,
    `  echo "$reads" > "${counterPath}"`,
    `  [ "$reads" -ge ${STATE_READS_BEFORE_SUPERSEDE} ] && echo 0 > "${toBash(join(slot, "watch.pid"))}"`,
  ];
}

// The stub writes its counter on the first read, so a loop that never polled
// left no file behind.
const stateReadsServed = (stubDir: string): number => {
  const counterPath = join(stubDir, STATE_READS_FILE);
  return existsSync(counterPath) ? Number(readFileSync(counterPath, "utf8")) : 0;
};

// The claim happens after the state fetch, so reaching it needs the two calls
// arming makes: the tab-separated state projection and the behind-by compare.
// `prState` is the PR state the projection reports, `ciDigest` its check
// digest, and `failedChecks` how many checks settled red. The line is served
// from a file so a digest's quotes and `$` reach the script byte for byte rather
// than through the stub's own quoting. With `watchedSlot`, the loop watching
// that slot steps down after STATE_READS_BEFORE_SUPERSEDE reads. `redCheckRuns`
// is the projection's red-check-runs field.
function stubGhDir(
  prState = "OPEN",
  ciDigest = "",
  failedChecks = 0,
  watchedSlot?: string,
  redCheckRuns = "",
): string {
  const dir = mkdtempSync(join(tmpdir(), "pr-watch-gh-"));
  const stateLinePath = join(dir, "state.tsv");
  writeFileSync(
    stateLinePath,
    `${prState}\tHEAD1\tBASE1\tMERGEABLE\t0\t0\t\t0\t${failedChecks}\t${ciDigest}\t${redCheckRuns}\n`,
  );
  const gh = join(dir, "gh");
  writeFileSync(
    gh,
    [
      "#!/usr/bin/env bash",
      'if [ "$1" = "auth" ]; then echo stub-token; exit 0; fi',
      'if [ "$1" = "api" ] && [ "$2" = "graphql" ]; then',
      ...(watchedSlot ? supersedeAfterStateReads(dir, watchedSlot) : []),
      `  cat "${toBash(stateLinePath)}"`,
      "  exit 0",
      "fi",
      "echo 0",
      "",
    ].join("\n"),
  );
  chmodSync(gh, 0o755);
  return dir;
}

// Arms a fresh slot with --no-exec and returns it. An omitted `session` runs the
// script with CLAUDE_CODE_SESSION_ID absent from the environment entirely.
//
// PATH is joined with the platform delimiter and native paths: a POSIX-joined
// PATH breaks locating `bash` itself on Windows, long before the stub matters.
function armSlot(session?: string, ownerFlagSession?: string, codex?: string, slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"))): string {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${stubGhDir()}${delimiter}${process.env.PATH ?? ""}`,
  };
  delete env.CODEX_SESSION_ID;
  if (codex) env.CODEX_SESSION_ID = codex;
  delete env.CLAUDE_CODE_SESSION_ID;
  if (session !== undefined) env.CLAUDE_CODE_SESSION_ID = session;
  execFileSync(
    "bash",
    [
      armPath,
      "--slot",
      toBash(slot),
      "--repo",
      "o/n",
      "--pr",
      "1",
      "--base",
      "master",
      ...(ownerFlagSession === undefined ? [] : ["--owner", ownerFlagSession]),
      "--no-exec",
    ],
    { env: env, stdio: "ignore" },
  );
  return slot;
}

// Seeds the pid from inside bash: Git Bash's `kill -0` resolves MSYS pids, not
// Win32 ones, so a Node pid reads as dead and the guard sees no live lease.
function leaseIsForeign(slot: string, currentSession: string): boolean {
  try {
    execFileSync(
      "bash",
      [
        "-c",
        'source "$SCRIPT"; echo $$ > "$SLOT/watch.pid"; watcher_lease_is_foreign "$SLOT" "$CURRENT"',
      ],
      {
        env: { ...process.env, SCRIPT: guardsPath, SLOT: toBash(slot), CURRENT: currentSession },
        stdio: "ignore",
      },
    );
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(!hasBash)("pr-watch-arm.sh slot ownership", () => {
  it("preserves a Codex owner on service rearm and acknowledges the queued wake only on owner drain", () => {
    const slot = armSlot(undefined, undefined, "codex-owner");
    const owner = () => JSON.parse(readFileSync(join(slot, "owner.json"), "utf8"));
    expect(owner()).toMatchObject({ session_id: "codex-owner", host: "codex" });
    const queued = join(slot, "watch-service.queued.out");
    const event = "EVENT pr=1 checks settled red head=abc\n";
    writeFileSync(queued, event);
    armSlot(undefined, "codex-owner", undefined, slot);
    expect(owner().host).toBe("codex");
    expect(readFileSync(queued, "utf8")).toBe(event);
    armSlot(undefined, "codex-owner", "codex-owner", slot);
    expect(existsSync(queued)).toBe(false);
    expect(readFileSync(join(slot, "watch-service.delivered.out"), "utf8")).toBe(event);
    armSlot("another-owner", undefined, undefined, slot);
    expect(owner().host).toBeUndefined();
  });

  it("claims the slot for the arming session", () => {
    const owner = JSON.parse(readFileSync(join(armSlot("session-abc"), "owner.json"), "utf8"));
    expect(owner.session_id).toBe("session-abc");
    expect(owner.claimed_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  });

  // An unknowable id is worse than none: reconcile reads any id it does not
  // recognise as another session's claim, so a placeholder strands the slot.
  it("leaves the slot unowned when the session id is unset", () => {
    expect(existsSync(join(armSlot(), "owner.json"))).toBe(false);
  });

  it("claims the slot for the owner --owner names, as the watch service arms outside every session", () => {
    const slot = armSlot(undefined, "recorded-owner");
    expect(JSON.parse(readFileSync(join(slot, "owner.json"), "utf8")).session_id).toBe("recorded-owner");
    expect(existsSync(join(slot, "watch-registration.json"))).toBe(true);
  });

  it("prefers --owner over the environment's session id", () => {
    const owner = JSON.parse(readFileSync(join(armSlot("whoever-ran-it", "recorded-owner"), "owner.json"), "utf8"));
    expect(owner.session_id).toBe("recorded-owner");
  });

  it("registers an owned slot with the watch service", () => {
    const registration = JSON.parse(readFileSync(join(armSlot("session-abc"), "watch-registration.json"), "utf8"));
    expect(registration.registered_by).toBe("pr-watch-arm");
    expect(registration.registered_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  });

  // Recovery resumes the owner; a slot with no owner has nobody to resume.
  it("leaves an unowned slot unregistered", () => {
    expect(existsSync(join(armSlot(), "watch-registration.json"))).toBe(false);
  });

  // The defect this claim closes. Without owner.json the guard reads a live
  // lease as "not foreign", so every later arm skips the slot as already owned
  // and an orphaned watcher holds it until the lifetime cap.
  it("writes an owner a later session can reclaim", () => {
    expect(leaseIsForeign(armSlot("session-abc"), "session-xyz")).toBe(true);
  });

  it("does not hand the arming session its own lease as foreign", () => {
    expect(leaseIsForeign(armSlot("session-abc"), "session-abc")).toBe(false);
  });
});

// Arms a slot and lets the loop run to its own exit, returning what it printed
// and how long it took. `window` and `interval` are seconds.
function runWatch(window: number, interval: number): { stdout: string; seconds: number } {
  const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${stubGhDir()}${delimiter}${process.env.PATH ?? ""}`,
    MUGGLE_PR_WATCH_MONITOR_WINDOW: String(window),
    MUGGLE_PR_WATCH_POLL_INTERVAL: String(interval),
  };
  const startedAt = Date.now();
  const stdout = execFileSync(
    "bash",
    [armPath, "--slot", toBash(slot), "--repo", "o/n", "--pr", "1", "--base", "master"],
    { env: env, encoding: "utf8", timeout: 60_000 },
  );
  return { stdout: stdout, seconds: (Date.now() - startedAt) / 1000 };
}

// Puts a gh in front of `stubDir`'s whose `auth token` takes `seconds` before
// answering, standing in for the start-up forks of a loaded machine.
function slowAuthInFront(stubDir: string, seconds: number): string {
  const dir = mkdtempSync(join(tmpdir(), "pr-watch-gh-"));
  const gh = join(dir, "gh");
  writeFileSync(
    gh,
    ["#!/usr/bin/env bash", `[ "$1" = "auth" ] && sleep ${seconds}`, `exec "${toBash(join(stubDir, "gh"))}" "$@"`, ""].join(
      "\n",
    ),
  );
  chmodSync(gh, 0o755);
  return dir;
}

// A watermark as arming seeds it for a PR with nothing handled yet, for a test
// that runs the loop without arming first.
const ZERO_FLOOR_WATERMARK = 'REV=0\nCOM=0\nTHREADS=""\nCIRED=""\nREBASED=""\nBLOCKED_CIDIGEST=""\nREBASE_HELD=""\n';

// Runs the loop over a seeded slot whose start-up takes `setupSeconds`, with a
// `window`-second window and an interval no window reaches, returning what it
// printed and how many state reads it made before it exited.
function runSlowStartWatch(setupSeconds: number, window: number): { stdout: string; stateReads: number } {
  const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
  writeFileSync(join(slot, "watch-watermark.env"), ZERO_FLOOR_WATERMARK);
  const stubDir = stubGhDir("OPEN", "", 0, slot);
  const stdout = execFileSync(
    "bash",
    [loopPath, "--slot", toBash(slot), "--repo", "o/n", "--pr", "1", "--base", "master"],
    {
      env: {
        ...process.env,
        PATH: `${slowAuthInFront(stubDir, setupSeconds)}${delimiter}${process.env.PATH ?? ""}`,
        MUGGLE_PR_WATCH_MONITOR_WINDOW: String(window),
        MUGGLE_PR_WATCH_POLL_INTERVAL: "600",
      },
      encoding: "utf8",
      timeout: 60_000,
    },
  );
  return { stdout: stdout, stateReads: stateReadsServed(stubDir) };
}

describe.skipIf(!hasBash)("pr-watch-loop.sh monitor window", () => {
  // The defect this closes: a loop that outlived its Monitor kept polling into a
  // closed pipe while its lease and heartbeat read healthy. Ending the loop with
  // its window hands the watch back to the session to re-arm.
  it("announces a rollover and exits once its window elapses", () => {
    expect(runWatch(2, 1).stdout).toMatch(/^ROLLOVER pr=1 /m);
  }, 60_000);

  // An interval far longer than the window stands in for a long fetch backoff:
  // the loop must wake at the window's end, not sleep past its monitor. The
  // interval is set so an unclamped sleep could not finish inside the bound
  // however fast the machine, while process spawns under a loaded parallel run
  // can take tens of seconds.
  it("does not sleep past its window", () => {
    expect(runWatch(2, 600).seconds).toBeLessThan(50);
  }, 60_000);

  // Every stdout line wakes the session, so a quiet window may add exactly one
  // line: the rollover itself.
  it("stays silent through quiet iterations", () => {
    const loopLines = runWatch(3, 1)
      .stdout.split("\n")
      .filter((line) => line.trim() && !/^(DRAIN|ARMED) /.test(line));
    expect(loopLines).toHaveLength(1);
    expect(loopLines[0]).toMatch(/^ROLLOVER /);
  }, 60_000);

  // A loop whose start-up outlasts its whole window must still look at the PR
  // once: rolling over unpolled hands back a watch that never saw a wake, and on
  // a box loaded enough to do it once it does it every window. One read, not
  // more: the pause after it is cut to the window's end.
  it("polls once before rolling over a window its start-up outlasted", () => {
    const { stdout, stateReads } = runSlowStartWatch(3, 1);
    expect(stdout).toMatch(/^ROLLOVER pr=1 /m);
    expect(stateReads).toBe(1);
  }, 60_000);
});

// Runs the loop over `slot` with gh answering from `stubDir`, until it reports
// or the stub supersedes it, returning what it printed.
function runLoopOverSlot(slot: string, stubDir: string, extraEnv: NodeJS.ProcessEnv = {}): string {
  return execFileSync(
    "bash",
    [loopPath, "--slot", toBash(slot), "--repo", "o/n", "--pr", "1", "--base", "master"],
    {
      env: { ...process.env, PATH: `${stubDir}${delimiter}${process.env.PATH ?? ""}`, ...UNWINDOWED_LOOP_ENV, ...extraEnv },
      encoding: "utf8",
      timeout: 60_000,
    },
  );
}

// A slot seeded as arming leaves it, with `blockedDigest` as the block's floor.
function seededSlot(blockedDigest = ""): string {
  const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
  writeFileSync(
    join(slot, "watch-watermark.env"),
    `REV=0\nCOM=0\nTHREADS=""\nCIRED=""\nREBASED=""\nBLOCKED_CIDIGEST="${blockedDigest}"\nREBASE_HELD=""\n`,
  );
  return slot;
}

// The owning session hears a background loop only when it exits, so a loop that
// reported and kept polling would leave its report unheard.
describe.skipIf(!hasBash)("pr-watch-loop.sh exits on report", () => {
  it("ends on the poll that found something, printing it", () => {
    const slot = seededSlot();
    const stubDir = stubGhDir("OPEN", "unit:FAILURE", 1, slot);
    const events = eventLines(runLoopOverSlot(slot, stubDir));
    expect(events).toEqual(["EVENT pr=1 checks settled red head=HEAD1"]);
    expect(stateReadsServed(stubDir)).toBe(1);
  }, 60_000);

  // Work the session saw and held would otherwise end every fresh loop at once.
  it("keeps what it reported quiet for the next loop", () => {
    const slot = seededSlot();
    runLoopOverSlot(slot, stubGhDir("OPEN", "unit:FAILURE", 1, slot, "unit#7"));
    expect(readSlotFile(slot, "watch-reported.env")).toContain('CIRED="HEAD1@unit#7"');
    const stubDir = stubGhDir("OPEN", "unit:FAILURE", 1, slot, "unit#7");
    expect(eventLines(runLoopOverSlot(slot, stubDir))).toEqual([]);
    expect(stateReadsServed(stubDir)).toBe(STATE_READS_BEFORE_SUPERSEDE);
  }, 60_000);

  // A settled walkthrough comment or a rerun publishes a new check run on the
  // same head; fix-ci waits on that verdict, so a red one must still be heard.
  it("reports a fresh red run on the same head", () => {
    const slot = seededSlot();
    runLoopOverSlot(slot, stubGhDir("OPEN", "muggle-walkthrough:FAILURE", 1, slot, "muggle-walkthrough#7"));
    const events = eventLines(
      runLoopOverSlot(slot, stubGhDir("OPEN", "muggle-walkthrough:FAILURE", 1, slot, "muggle-walkthrough#8")),
    );
    expect(events).toEqual(["EVENT pr=1 checks settled red head=HEAD1"]);
  }, 60_000);

  it("holds a reported digest only for the block it was reported under", () => {
    const slot = seededSlot(blockedDigest);
    expect(eventLines(runLoopOverSlot(slot, stubGhDir("OPEN", rerunDigest, 0, slot)))).toHaveLength(1);
    expect(eventLines(runLoopOverSlot(slot, stubGhDir("OPEN", rerunDigest, 0, slot)))).toEqual([]);
    const reblocked = seededSlot("a-later-block:FAILURE");
    writeFileSync(join(reblocked, "watch-reported.env"), readSlotFile(slot, "watch-reported.env"));
    expect(eventLines(runLoopOverSlot(reblocked, stubGhDir("OPEN", rerunDigest, 0, reblocked)))).toHaveLength(1);
  }, 60_000);

  // A comment the session read and left needs no second wake.
  it("reports a comment once, however many loops follow", () => {
    const slot = seededSlot();
    const commentedStub = (): string => {
      const stubDir = stubGhDir("OPEN", "", 0, slot);
      writeFileSync(join(stubDir, "state.tsv"), "OPEN\tHEAD1\tBASE1\tMERGEABLE\t0\t7\t\t0\t0\t\n");
      return stubDir;
    };
    expect(eventLines(runLoopOverSlot(slot, commentedStub()))).toEqual(["EVENT pr=1 new thread comment id=7"]);
    expect(eventLines(runLoopOverSlot(slot, commentedStub()))).toEqual([]);
  }, 60_000);

  // Its exit wakes the session like any report, so it must say why.
  it("announces the end of its lifetime", () => {
    const slot = seededSlot();
    const stdout = runLoopOverSlot(slot, stubGhDir(), {
      MUGGLE_PR_WATCH_MAX_LIFETIME: "1",
      MUGGLE_PR_WATCH_POLL_INTERVAL: "1",
    });
    expect(stdout).toMatch(/^EXPIRED pr=1 /m);
  }, 60_000);

  // The watch service hears a loop it started from the slot, so the loop says so;
  // a session's arm takes the slot back, along with any report the service held.
  it("records the watch service as its listener, and a session arm clears it", () => {
    const slot = seededSlot();
    const quickExit = { MUGGLE_PR_WATCH_MAX_LIFETIME: "1", MUGGLE_PR_WATCH_POLL_INTERVAL: "1" };
    runLoopOverSlot(slot, stubGhDir(), { ...quickExit, MUGGLE_PR_WATCH_LISTENER: "muggle-watch" });
    expect(readSlotFile(slot, "watch-listener").trim()).toBe("muggle-watch");
    writeFileSync(join(slot, "watch-service.out"), "EVENT pr=1 new submitted review id=42\n");
    writeFileSync(join(slot, "watch-service.queued.out"), "EVENT pr=1 new conversation comment id=9\n");
    runLoopOverSlot(slot, stubGhDir(), quickExit);
    expect(existsSync(join(slot, "watch-listener"))).toBe(false);
    expect(existsSync(join(slot, "watch-service.out"))).toBe(false);
    expect(existsSync(join(slot, "watch-service.queued.out"))).toBe(false);
  }, 60_000);
});

// Every idle wake now ends in a re-arm, so a review landing between the session's
// last read and the re-arm's must not be floored by the re-arm's own read.
describe.skipIf(!hasBash)("pr-watch-arm.sh re-arms over the session's floors", () => {
  function rearm(previousWatermark: string, liveStateLine: string): { slot: string; stdout: string } {
    const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
    writeFileSync(join(slot, "watch-watermark.env"), previousWatermark);
    const stubDir = stubGhDir("OPEN", "", 0, slot);
    writeFileSync(join(stubDir, "state.tsv"), liveStateLine);
    const stdout = execFileSync(
      "bash",
      [armPath, "--slot", toBash(slot), "--repo", "o/n", "--pr", "1", "--base", "master"],
      { env: { ...process.env, PATH: `${stubDir}${delimiter}${process.env.PATH ?? ""}`, ...UNWINDOWED_LOOP_ENV }, encoding: "utf8", timeout: 60_000 },
    );
    return { slot: slot, stdout: stdout };
  }

  it("keeps the review floor the session held, so the newer review still wakes it", () => {
    const { slot, stdout } = rearm(
      'REV=5\nCOM=0\nTHREADS=""\nCIRED=""\nREBASED=""\nBLOCKED_CIDIGEST=""\nREBASE_HELD=""\n',
      "OPEN\tHEAD1\tBASE1\tMERGEABLE\t9\t0\t\t0\t0\t\n",
    );
    expect(readSlotFile(slot, "watch-watermark.env")).toContain("REV=5\n");
    expect(eventLines(stdout)).toEqual(["EVENT pr=1 new submitted review id=9"]);
  }, 60_000);

  // A thread resolved since it was floored drops out, so unresolving it again is news.
  it("keeps only the floored threads that are still unresolved", () => {
    const { slot, stdout } = rearm(
      'REV=0\nCOM=0\nTHREADS="t1;t2"\nCIRED=""\nREBASED=""\nBLOCKED_CIDIGEST=""\nREBASE_HELD=""\n',
      "OPEN\tHEAD1\tBASE1\tMERGEABLE\t0\t0\tt2;t3\t0\t0\t\n",
    );
    expect(readSlotFile(slot, "watch-watermark.env")).toContain('THREADS="t2"\n');
    expect(eventLines(stdout)).toEqual(["EVENT pr=1 thread newly unresolved id=t3"]);
  }, 60_000);
});

// Runs one watch script against a merged PR and returns the command it was run
// as alongside what it printed — the two halves the post-merge guardrail reads.
function runAgainstMergedPr(script: string): { command: string; stdout: string } {
  const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
  // The loop waits for arming to seed this before it polls at all.
  writeFileSync(join(slot, "watch-watermark.env"), ZERO_FLOOR_WATERMARK);
  const args = [script, "--slot", toBash(slot), "--repo", "o/n", "--pr", "7", "--base", "master"];
  const stdout = execFileSync("bash", args, {
    env: { ...process.env, PATH: `${stubGhDir("MERGED")}${delimiter}${process.env.PATH ?? ""}` },
    encoding: "utf8",
    timeout: 60_000,
  });
  return { command: `bash ${args.join(" ")}`, stdout: stdout };
}

// The post-merge guardrail recognises the terminal line by pattern, so it has to
// be checked against what the scripts really print. It drifted once already: the
// pattern kept the generated watch.sh's form after the loop moved into a file and
// changed it, and every test went on feeding the old form.
describe.skipIf(!hasBash)("terminal line contract with the post-merge guardrail", () => {
  it("recognises the line the arm script prints for an already-merged PR", () => {
    const { command, stdout } = runAgainstMergedPr(armPath);
    expect(detectPrTerminal({ tool_name: "Bash", tool_input: { command: command }, tool_response: { stdout: stdout } }))
      .toEqual({ prNumber: 7, verdict: PrTerminalVerdict.Merged, isWatchReport: true });
  }, 60_000);

  it("recognises the line the loop prints when the PR merges", () => {
    const { command, stdout } = runAgainstMergedPr(loopPath);
    expect(detectPrTerminal({ tool_name: "Bash", tool_input: { command: command }, tool_response: { stdout: stdout } }))
      .toEqual({ prNumber: 7, verdict: PrTerminalVerdict.Merged, isWatchReport: true });
  }, 60_000);
});

interface BaseMovementFixture {
  /** The base commit GitHub recorded at the PR's last head push. */
  baseRefOid: string;
  /** Where the base branch points now. */
  baseTipOid: string;
  behindBy: number;
}

// Unlike stubGhDir, this answers the state query by running the projection the
// caller passed through `--jq` over a raw GraphQL snapshot, so the base half of
// the rebase key comes out of the real fetch and filter rather than a canned line.
// `watchedSlot` ends a loop as stubGhDir's does.
function stubGhFromSnapshot(fixture: BaseMovementFixture, watchedSlot?: string): string {
  const dir = mkdtempSync(join(tmpdir(), "pr-watch-gh-"));
  const snapshotPath = join(dir, "pr.json");
  writeFileSync(
    snapshotPath,
    JSON.stringify({
      data: {
        repository: {
          pullRequest: {
            state: "OPEN",
            headRefOid: "HEAD1",
            baseRefOid: fixture.baseRefOid,
            baseRef: { target: { oid: fixture.baseTipOid } },
            mergeable: "MERGEABLE",
            commits: { nodes: [] },
            reviews: { nodes: [] },
            reviewThreads: { nodes: [] },
          },
        },
      },
    }),
  );
  const gh = join(dir, "gh");
  writeFileSync(
    gh,
    [
      "#!/usr/bin/env bash",
      'if [ "$1" = "auth" ]; then echo stub-token; exit 0; fi',
      'if [ "$1" = "api" ] && [ "$2" = "graphql" ]; then',
      '  while [ $# -gt 0 ]; do [ "$1" = "--jq" ] && projection="$2"; shift; done',
      ...(watchedSlot ? supersedeAfterStateReads(dir, watchedSlot) : []),
      // jq on Windows ends lines with CRLF; gh's built-in filter does not.
      `  jq -r "$projection" "${toBash(snapshotPath)}" | tr -d '\\r'`,
      "  exit 0",
      "fi",
      `echo ${fixture.behindBy}`,
      "",
    ].join("\n"),
  );
  chmodSync(gh, 0o755);
  return dir;
}

// A home whose preferences cap catch-up rebases at `maxCatchUpRebases`, so a
// test of the budget does not depend on the machine's own preferences.
function homeWithRebaseCap(maxCatchUpRebases: number): NodeJS.ProcessEnv {
  const home = mkdtempSync(join(tmpdir(), "pr-watch-home-"));
  mkdirSync(join(home, ".muggle-ai"), { recursive: true });
  writeFileSync(
    join(home, ".muggle-ai", "preferences.json"),
    JSON.stringify({ preferences: { maxCatchUpRebases: maxCatchUpRebases } }),
  );
  return { HOME: home, USERPROFILE: home };
}

// Arms PR o/n#1 against the base-movement fixture, over `lastSeenEntry` as the
// PR's last_seen.json entry when given. With `watch` the loop then polls once,
// as armOverLastSeen's does. `homeEnv` overrides where preferences are read.
function armAgainstBaseMovement(
  fixture: BaseMovementFixture,
  lastSeenEntry?: object,
  watch = false,
  homeEnv: NodeJS.ProcessEnv = {},
): { slot: string; stdout: string } {
  const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
  if (lastSeenEntry) writeFileSync(join(slot, "last_seen.json"), JSON.stringify({ "o/n#1": lastSeenEntry }));
  const args = [armPath, "--slot", toBash(slot), "--repo", "o/n", "--pr", "1", "--base", "master"];
  const stubDir = stubGhFromSnapshot(fixture, slot);
  const stdout = execFileSync("bash", watch ? args : [...args, "--no-exec"], {
    env: {
      ...process.env,
      ...homeEnv,
      PATH: `${stubDir}${delimiter}${process.env.PATH ?? ""}`,
      ...UNWINDOWED_LOOP_ENV,
    },
    encoding: "utf8",
    timeout: 60_000,
  });
  if (watch) expect(stateReadsServed(stubDir)).toBe(STATE_READS_BEFORE_SUPERSEDE);
  return { slot: slot, stdout: stdout };
}

const readSlotFile = (slot: string, fileName: string): string => readFileSync(join(slot, fileName), "utf8");

// Runs the loop over a slot whose rebase floor is `rebasedFloor` and rebase hold
// `rebaseHeld` until it reports or STATE_READS_BEFORE_SUPERSEDE quiet polls
// pass, returning only the EVENT lines it printed.
function watchAgainstBaseMovement(fixture: BaseMovementFixture, rebasedFloor: string, rebaseHeld = ""): string[] {
  const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
  writeFileSync(
    join(slot, "watch-watermark.env"),
    `REV=0\nCOM=0\nTHREADS=""\nCIRED=""\nREBASED="${rebasedFloor}"\nBLOCKED_CIDIGEST=""\nREBASE_HELD="${rebaseHeld}"\n`,
  );
  const stubDir = stubGhFromSnapshot(fixture, slot);
  const stdout = execFileSync(
    "bash",
    [loopPath, "--slot", toBash(slot), "--repo", "o/n", "--pr", "1", "--base", "master"],
    {
      env: { ...process.env, PATH: `${stubDir}${delimiter}${process.env.PATH ?? ""}`, ...UNWINDOWED_LOOP_ENV },
      encoding: "utf8",
      timeout: 60_000,
    },
  );
  const events = stdout.split("\n").filter((line) => line.startsWith("EVENT "));
  expect(stateReadsServed(stubDir)).toBe(events.length > 0 ? 1 : STATE_READS_BEFORE_SUPERSEDE);
  return events;
}

// GitHub advances baseRefOid only when the head is pushed, never when the base
// branch moves. A key built from it stays equal to an escalated or floored key
// however far the base advances, so a blocked branch never wakes again.
describe.skipIf(!hasBash || !hasJq)("rebase key tracks the base branch tip", () => {
  const staleRecordedBase: BaseMovementFixture = { baseRefOid: "BASEOLD", baseTipOid: "BASENEW", behindBy: 3 };

  it("wakes once when the base tip moves under an unchanged head and a stale baseRefOid", () => {
    const events = watchAgainstBaseMovement(staleRecordedBase, "HEAD1..BASEOLD");
    expect(events).toHaveLength(1);
    expect(events[0]).toContain("rebase due key=HEAD1..BASENEW");
  }, 60_000);

  it("stays quiet while neither the head nor the base tip has moved", () => {
    expect(watchAgainstBaseMovement(staleRecordedBase, "HEAD1..BASENEW")).toEqual([]);
  }, 60_000);

  it("seeds the rebase floor from the base tip once a rebase ran for that key", () => {
    const { slot } = armAgainstBaseMovement(staleRecordedBase, { conflict_resolve_attempts: { "HEAD1..BASENEW": 1 } });
    expect(readSlotFile(slot, "watch-watermark.env")).toContain('REBASED="HEAD1..BASENEW"');
  }, 60_000);
});

// Arming is not handling. A session that re-armed at every rollover used to
// floor the stale branch each time — the drain said "handled by the arming
// session" — so the loop never woke on it again and no rebase ever ran.
describe.skipIf(!hasBash || !hasJq)("pr-watch-arm.sh floors only attempted work", () => {
  const stale: BaseMovementFixture = { baseRefOid: "BASEOLD", baseTipOid: "BASENEW", behindBy: 3 };

  it("leaves a stale branch unfloored when no rebase was attempted, and says so", () => {
    const { slot, stdout } = armAgainstBaseMovement(stale);
    expect(readSlotFile(slot, "watch-watermark.env")).toContain('REBASED=""');
    expect(stdout).toMatch(/^DRAIN branch stale at arm time — no rebase attempt recorded for key HEAD1\.\.BASENEW, not floored/m);
    expect(stdout).not.toContain("handled by the arming session");
  }, 60_000);

  it("does not take an escalation entry with no attempt behind it as handled", () => {
    const { slot } = armAgainstBaseMovement(stale, { conflict_escalated_keys: ["HEAD1..BASENEW"] });
    expect(readSlotFile(slot, "watch-watermark.env")).toContain('REBASED=""');
  }, 60_000);

  it("ignores an attempt recorded for another key", () => {
    const { slot } = armAgainstBaseMovement(stale, { conflict_resolve_attempts: { "HEAD1..BASEOLD": 2 } });
    expect(readSlotFile(slot, "watch-watermark.env")).toContain('REBASED=""');
  }, 60_000);

  it("records the due rebase for the turn-end gate", () => {
    const { slot } = armAgainstBaseMovement(stale);
    expect(readSlotFile(slot, "watch-due.env")).toBe(
      'HEAD="HEAD1"\nREBASE_DUE="HEAD1..BASENEW"\nCI_RED_HEAD=""\nFEEDBACK_REVIEWS=""\nFEEDBACK_CONVERSATION=""\nFEEDBACK_THREADS=""\n',
    );
  }, 60_000);

  it("records nothing due for a current branch", () => {
    const { slot } = armAgainstBaseMovement({ baseRefOid: "BASE1", baseTipOid: "BASE1", behindBy: 0 });
    expect(readSlotFile(slot, "watch-due.env")).toBe("");
  }, 60_000);

  it("wakes the re-armed loop on the stale branch it did not floor, and keeps it recorded as due", () => {
    const { slot, stdout } = armAgainstBaseMovement(stale, undefined, true);
    const events = stdout.split("\n").filter((line) => line.startsWith("EVENT "));
    expect(events).toHaveLength(1);
    expect(events[0]).toContain("rebase due key=HEAD1..BASENEW");
    expect(readSlotFile(slot, "watch-due.env")).toContain('REBASE_DUE="HEAD1..BASENEW"');
  }, 60_000);

  // A floored key is one already reported due; the loop must not read the floor
  // as "current" and clear the record the gate checks.
  it("keeps a floored key recorded as due through the loop", () => {
    const { slot } = armAgainstBaseMovement(stale, { conflict_resolve_attempts: { "HEAD1..BASENEW": 1 } }, true);
    expect(readSlotFile(slot, "watch-due.env")).toContain('REBASE_DUE="HEAD1..BASENEW"');
  }, 60_000);
});

// The tick refuses every rebase once the PR spends its catch-up budget, so a
// rebase the watch announced then — at each re-arm, rollover and base move —
// asked the session for work the verdict would only turn down.
describe.skipIf(!hasBash || !hasJq)("pr-watch-arm.sh holds a spent catch-up rebase budget", () => {
  const stale: BaseMovementFixture = { baseRefOid: "BASEOLD", baseTipOid: "BASENEW", behindBy: 3 };
  const spentBudget = { catch_up_rebases: 3 };

  it("says the stale branch is held, never asks for a rebase, and records nothing due", () => {
    const { slot, stdout } = armAgainstBaseMovement(stale, spentBudget, false, homeWithRebaseCap(3));
    expect(stdout).toMatch(/^DRAIN branch stale at arm time — catch-up rebase budget spent .*held for the owner/m);
    expect(stdout).not.toContain("dispatch rebase");
    expect(readSlotFile(slot, "watch-watermark.env")).toContain('REBASE_HELD="1"');
    expect(readSlotFile(slot, "watch-due.env")).toBe("");
  }, 60_000);

  it("holds a current branch too, so the next base move stays quiet", () => {
    const current: BaseMovementFixture = { baseRefOid: "BASE1", baseTipOid: "BASE1", behindBy: 0 };
    const { slot, stdout } = armAgainstBaseMovement(current, spentBudget, false, homeWithRebaseCap(3));
    expect(readSlotFile(slot, "watch-watermark.env")).toContain('REBASE_HELD="1"');
    expect(stdout).not.toContain("DRAIN branch stale");
  }, 60_000);

  it("keeps the re-armed loop silent on the stale branch", () => {
    const { slot, stdout } = armAgainstBaseMovement(stale, spentBudget, true, homeWithRebaseCap(3));
    expect(eventLines(stdout)).toEqual([]);
    expect(readSlotFile(slot, "watch-due.env")).toBe("");
  }, 60_000);

  it("arms as before once the owner raises the cap", () => {
    const { slot, stdout } = armAgainstBaseMovement(stale, spentBudget, false, homeWithRebaseCap(4));
    expect(readSlotFile(slot, "watch-watermark.env")).toContain('REBASE_HELD=""');
    expect(stdout).toMatch(/not floored: dispatch rebase$/m);
  }, 60_000);

  it("raises no rebase wake from a held watermark however far the base moves", () => {
    expect(watchAgainstBaseMovement(stale, "HEAD1..BASEOLD", "1")).toEqual([]);
  }, 60_000);
});

// Arms o/n#1 with HEAD1's checks settled red, over `lastSeenEntry` when given; `extraEnv` lands on top of the run's env.
function armOverRedHead(lastSeenEntry?: object, extraEnv: NodeJS.ProcessEnv = {}): { slot: string; stdout: string } {
  const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
  if (lastSeenEntry) writeFileSync(join(slot, "last_seen.json"), JSON.stringify({ "o/n#1": lastSeenEntry }));
  const stdout = execFileSync(
    "bash",
    [armPath, "--slot", toBash(slot), "--repo", "o/n", "--pr", "1", "--base", "master", "--no-exec"],
    {
      env: {
        ...process.env,
        PATH: `${stubGhDir("OPEN", "unit:FAILURE", 1, undefined, "unit#7")}${delimiter}${process.env.PATH ?? ""}`,
        ...extraEnv,
      },
      encoding: "utf8",
      timeout: 60_000,
    },
  );
  return { slot: slot, stdout: stdout };
}

describe.skipIf(!hasBash)("pr-watch-arm.sh red-CI floor", () => {
  it("leaves a red head unfloored when no fix was attempted", () => {
    const { slot, stdout } = armOverRedHead();
    expect(readSlotFile(slot, "watch-watermark.env")).toContain('CIRED=""');
    expect(stdout).toMatch(/^DRAIN ci red at arm time — fix-ci not finished with head HEAD1, not floored/m);
    expect(readSlotFile(slot, "watch-due.env")).toContain('CI_RED_HEAD="HEAD1"');
  }, 60_000);

  it("does not take a CI escalation with no fix behind it as handled", () => {
    expect(readSlotFile(armOverRedHead({ ci_escalated_shas: ["HEAD1"] }).slot, "watch-watermark.env")).toContain('CIRED=""');
  }, 60_000);

  // The count is written before the fix runs, so writing it alone proves nothing
  // changed on the PR.
  it("does not take a lone fix-ci attempt as handled", () => {
    const { slot, stdout } = armOverRedHead({ ci_fix_attempts: { HEAD1: 1 } });
    expect(readSlotFile(slot, "watch-watermark.env")).toContain('CIRED=""');
    expect(stdout).toMatch(/not floored: dispatch fix-ci$/m);
  }, 60_000);

  it("floors the red verdict once fix-ci escalated it", () => {
    const { slot, stdout } = armOverRedHead({ ci_fix_attempts: { HEAD1: 1 }, ci_escalated_shas: ["HEAD1"] });
    expect(readSlotFile(slot, "watch-watermark.env")).toContain('CIRED="HEAD1@unit#7"');
    expect(stdout).toMatch(/^DRAIN ci red at arm time — fix-ci escalated or spent its attempts on head HEAD1, floored/m);
  }, 60_000);

  it("floors the red verdict once fix-ci spent its attempts", () => {
    const { slot } = armOverRedHead({ ci_fix_attempts: { HEAD1: 3 } });
    expect(readSlotFile(slot, "watch-watermark.env")).toContain('CIRED="HEAD1@unit#7"');
  }, 60_000);
});

// Spaces, parens, colons and commas: every separator the real projection emits.
const blockedDigest = "agent-gate-eval:SUCCESS,codex-compat (macos-latest):FAILURE,node-compat (22):CANCELLED";
const rerunDigest = "agent-gate-eval:SUCCESS,codex-compat (macos-latest):SUCCESS,node-compat (22):CANCELLED";

// One last_seen.json entry, blocked on `ciDigest`, in the slot schema's shape.
function blockedEntry(ciDigest: string): object {
  return {
    lastBodyReviewId: 0,
    blocked: {
      reason: "ci_escalated",
      since: "2026-01-01T00:00:00Z",
      fingerprint: { head_sha: "HEAD1", latest_review_id: 0, ci_digest: ciDigest },
    },
  };
}

// Arms PR o/n#1 over a slot holding `lastSeen` as its last_seen.json (none when
// undefined) while the live checks read `liveDigest`. With `watch` the loop then
// polls once: the arm's drain read is the first of the stub's reads, and arming
// forks enough that a second poll would push a loaded box past the timeout.
// Throws if arming fails.
function armOverLastSeen(
  lastSeen: string | undefined,
  liveDigest: string,
  watch: boolean,
): { watermarkLines: string[]; stdout: string } {
  const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
  if (lastSeen !== undefined) writeFileSync(join(slot, "last_seen.json"), lastSeen);
  const args = [armPath, "--slot", toBash(slot), "--repo", "o/n", "--pr", "1", "--base", "master"];
  const stubDir = stubGhDir("OPEN", liveDigest, 0, slot);
  const stdout = execFileSync("bash", watch ? args : [...args, "--no-exec"], {
    env: { ...process.env, PATH: `${stubDir}${delimiter}${process.env.PATH ?? ""}`, ...UNWINDOWED_LOOP_ENV },
    encoding: "utf8",
    timeout: 60_000,
  });
  if (watch) expect(stateReadsServed(stubDir)).toBe(STATE_READS_BEFORE_SUPERSEDE);
  return {
    watermarkLines: readFileSync(join(slot, "watch-watermark.env"), "utf8").split("\n"),
    stdout: stdout,
  };
}

const eventLines = (stdout: string) => stdout.split("\n").filter((line) => line.startsWith("EVENT "));

// Re-arming happens every monitor window, blocked or not. Seeding the floor
// empty on a blocked slot disarmed the resume probe at the first rollover, and
// the watch then slept through the CI rerun the block was waiting on.
describe.skipIf(!hasBash)("pr-watch-arm.sh blocked-resume floor", () => {
  it("seeds the floor from the blocked fingerprint's ci digest", () => {
    const { watermarkLines } = armOverLastSeen(JSON.stringify({ "o/n#1": blockedEntry(blockedDigest) }), blockedDigest, false);
    expect(watermarkLines).toContain(`BLOCKED_CIDIGEST="${blockedDigest}"`);
  }, 60_000);

  // Any byte lost between the write and the loop's read would read as a digest
  // move and wake a block whose CI never changed.
  it("reads back unchanged, so a blocked watch stays quiet while its CI holds", () => {
    expect(eventLines(armOverLastSeen(JSON.stringify({ "o/n#1": blockedEntry(blockedDigest) }), blockedDigest, true).stdout))
      .toEqual([]);
  }, 60_000);

  it("wakes a re-armed blocked watch when a CI rerun moves the digest", () => {
    const events = eventLines(armOverLastSeen(JSON.stringify({ "o/n#1": blockedEntry(blockedDigest) }), rerunDigest, true).stdout);
    expect(events).toHaveLength(1);
    expect(events[0]).toContain("ci digest moved while blocked");
  }, 60_000);

  // Another PR's block in the same file is not this PR's.
  it("leaves the floor empty for an unblocked PR", () => {
    const lastSeen = JSON.stringify({ "o/n#1": { lastBodyReviewId: 0 }, "o/n#2": blockedEntry(blockedDigest) });
    expect(armOverLastSeen(lastSeen, blockedDigest, false).watermarkLines).toContain('BLOCKED_CIDIGEST=""');
  }, 60_000);

  it("arms with an empty floor when last_seen.json is missing", () => {
    expect(armOverLastSeen(undefined, blockedDigest, false).watermarkLines).toContain('BLOCKED_CIDIGEST=""');
  }, 60_000);

  // Truncated mid-write, yet still holding a complete `"ci_digest": "..."` pair
  // a pattern match would take.
  it("arms with an empty floor when last_seen.json is malformed", () => {
    const truncated = JSON.stringify({ "o/n#1": blockedEntry(blockedDigest) }).slice(0, -1);
    const { watermarkLines, stdout } = armOverLastSeen(truncated, blockedDigest, false);
    expect(watermarkLines).toContain('BLOCKED_CIDIGEST=""');
    expect(stdout).toMatch(/^ARMED pr=1 /m);
  }, 60_000);

  // The watermark is line-based and the last match wins, so a digest carrying a
  // newline would forge whatever floor follows it.
  it("drops a digest spanning lines rather than letting it forge a floor", () => {
    const { watermarkLines } = armOverLastSeen(JSON.stringify({ "o/n#1": blockedEntry("x\nREV=999999") }), "", false);
    expect(watermarkLines).toContain('BLOCKED_CIDIGEST=""');
    expect(watermarkLines.filter((line) => line.startsWith("REV="))).toEqual(["REV=0"]);
  }, 60_000);

  // Check names come from the PR's own workflow files, so the digest is
  // author-controlled text and must never be evaluated on either side.
  it("carries shell syntax in a digest as inert text", () => {
    const marker = toBash(join(mkdtempSync(join(tmpdir(), "pr-watch-marker-")), "evaluated"));
    const hostileDigest = `deploy $(touch ${marker}) \`touch ${marker}\` "quoted":SUCCESS`;
    const { watermarkLines, stdout } = armOverLastSeen(
      JSON.stringify({ "o/n#1": blockedEntry(hostileDigest) }),
      hostileDigest,
      true,
    );
    expect(watermarkLines).toContain(`BLOCKED_CIDIGEST="${hostileDigest}"`);
    expect(eventLines(stdout)).toEqual([]);
    expect(existsSync(marker)).toBe(false);
  }, 60_000);
});

// A blocked head waiting out a provider outage, with the wait's retry time `retryAt`.
function waitingEntry(retryAt: string): object {
  return {
    ...blockedEntry(blockedDigest),
    ci_fix_attempts: { HEAD1: 1 },
    ci_escalated_shas: ["HEAD1"],
    ci_wait: { head_sha: "HEAD1", reason: "Anthropic usage limit", retry_at: retryAt },
  };
}

// The #570 incident: an outage stopped the repair, the outage ended, and nothing on
// the PR moved, so the block held until someone pushed.
describe.skipIf(!hasBash)("pr-watch-arm.sh repair-wait retry", () => {
  it("seeds the retry time and wakes once it has passed", () => {
    const { watermarkLines, stdout } = armOverLastSeen(
      JSON.stringify({ "o/n#1": waitingEntry("2020-01-01T00:00:00Z") }),
      blockedDigest,
      true,
    );
    expect(watermarkLines).toContain(`CI_RETRY_AT="${Date.parse("2020-01-01T00:00:00Z") / 1000}"`);
    const events = eventLines(stdout);
    expect(events).toHaveLength(1);
    expect(events[0]).toContain("repair wait elapsed");
  }, 60_000);

  it("stays quiet while the wait is still running", () => {
    const { watermarkLines, stdout } = armOverLastSeen(
      JSON.stringify({ "o/n#1": waitingEntry("2999-01-01T00:00:00Z") }),
      blockedDigest,
      true,
    );
    expect(watermarkLines).toContain(`CI_RETRY_AT="${Date.parse("2999-01-01T00:00:00Z") / 1000}"`);
    expect(eventLines(stdout)).toEqual([]);
  }, 60_000);

  it("leaves the retry time empty when no wait names the head", () => {
    expect(armOverLastSeen(JSON.stringify({ "o/n#1": blockedEntry(blockedDigest) }), blockedDigest, false).watermarkLines)
      .toContain('CI_RETRY_AT=""');
  }, 60_000);
});

// A state line whose only news is `latestConversation` as the newest human
// comment on the PR's Conversation tab.
const conversationStateLine = (latestConversation: number): string =>
  `OPEN\tHEAD1\tBASE1\tMERGEABLE\t0\t0\t\t0\t0\t\t\t${latestConversation}\n`;

const conversationWatermark = (conversationFloor: number): string =>
  `REV=0\nCOM=0\nCONV=${conversationFloor}\nTHREADS=""\nCIRED=""\nREBASED=""\nBLOCKED_CIDIGEST=""\nREBASE_HELD=""\n`;

// Arms o/n#1 over a slot holding `previousWatermark` (a first arm when
// undefined) while the PR reads `stateLine`, then lets the loop poll until the
// stub supersedes it.
function armOverConversation(
  previousWatermark: string | undefined,
  stateLine: string,
): { slot: string; stdout: string } {
  const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
  if (previousWatermark !== undefined) writeFileSync(join(slot, "watch-watermark.env"), previousWatermark);
  const stubDir = stubGhDir("OPEN", "", 0, slot);
  writeFileSync(join(stubDir, "state.tsv"), stateLine);
  const stdout = execFileSync(
    "bash",
    [armPath, "--slot", toBash(slot), "--repo", "o/n", "--pr", "1", "--base", "master"],
    {
      env: { ...process.env, PATH: `${stubDir}${delimiter}${process.env.PATH ?? ""}`, ...UNWINDOWED_LOOP_ENV },
      encoding: "utf8",
      timeout: 60_000,
    },
  );
  return { slot: slot, stdout: stdout };
}

// Runs the loop over `slot`'s existing watermark while the PR reads `stateLine`.
function loopOverConversation(slot: string, stateLine: string): string {
  const stubDir = stubGhDir("OPEN", "", 0, slot);
  writeFileSync(join(stubDir, "state.tsv"), stateLine);
  return runLoopOverSlot(slot, stubDir);
}

describe.skipIf(!hasBash)("PR conversation comments", () => {
  // Seeded from the drain's own read: the comment the drain printed is floored,
  // so the loop never reports it a second time.
  it("seeds the conversation floor from the drain read on a first arm", () => {
    const { slot, stdout } = armOverConversation(undefined, conversationStateLine(42));
    expect(stdout).toContain("latest-conversation-comment=42");
    expect(readSlotFile(slot, "watch-watermark.env")).toContain("CONV=42\n");
    expect(eventLines(stdout)).toEqual([]);
  }, 60_000);

  it("wakes on a newer human comment, once however many loops follow", () => {
    const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
    writeFileSync(join(slot, "watch-watermark.env"), conversationWatermark(42));
    expect(eventLines(loopOverConversation(slot, conversationStateLine(43)))).toEqual([
      "EVENT pr=1 new conversation comment id=43",
    ]);
    expect(readSlotFile(slot, "watch-reported.env")).toContain("CONV=43\n");
    expect(eventLines(loopOverConversation(slot, conversationStateLine(43)))).toEqual([]);
  }, 60_000);

  // After the cycle advances CONV to the comment it answered, the loop's own
  // signed reply is invisible to the projection, so the newest human id stays at
  // the floor.
  it("stays quiet after the reply once the cycle advanced the floor", () => {
    const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
    writeFileSync(join(slot, "watch-watermark.env"), conversationWatermark(43));
    expect(eventLines(loopOverConversation(slot, conversationStateLine(43)))).toEqual([]);
  }, 60_000);

  it("keeps the floor the session held on a re-arm, so the newer comment still wakes it", () => {
    const { slot, stdout } = armOverConversation(conversationWatermark(40), conversationStateLine(42));
    expect(readSlotFile(slot, "watch-watermark.env")).toContain("CONV=40\n");
    expect(eventLines(stdout)).toEqual(["EVENT pr=1 new conversation comment id=42"]);
  }, 60_000);

  // A slot armed before this floor existed has nothing to carry; reading its
  // absence as zero would report the PR's whole comment history.
  it("seeds a watermark that predates the floor from the drain read", () => {
    const { slot, stdout } = armOverConversation(ZERO_FLOOR_WATERMARK, conversationStateLine(42));
    expect(readSlotFile(slot, "watch-watermark.env")).toContain("CONV=42\n");
    expect(eventLines(stdout)).toEqual([]);
  }, 60_000);

  it("keeps a loop over a watermark that predates the floor quiet on old comments", () => {
    const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
    writeFileSync(join(slot, "watch-watermark.env"), ZERO_FLOOR_WATERMARK);
    expect(eventLines(loopOverConversation(slot, conversationStateLine(42)))).toEqual([]);
  }, 60_000);
});

// A state line carrying the projection's feedback lists: `latestReview`,
// `latestComment` and `latestConversation` as the maxima, then the body-only
// review ids, the conversation comment ids and the unanswered threads'
// `<comment>:<review>` pairs. Its checks have settled red and it conflicts with
// its base, so fix-ci and a rebase are both due beside the feedback.
function feedbackStateLine(feedback: {
  latestReview?: number;
  latestComment?: number;
  threadIds?: string;
  latestConversation?: number;
  bodyOnlyReviewIds?: string;
  conversationCommentIds?: string;
  unansweredThreads?: string;
}): string {
  return (
    [
      "OPEN",
      "HEAD1",
      "BASE1",
      "CONFLICTING",
      feedback.latestReview ?? 0,
      feedback.latestComment ?? 0,
      feedback.threadIds ?? "",
      0,
      1,
      "unit:FAILURE",
      "unit#7",
      feedback.latestConversation ?? 0,
      feedback.bodyOnlyReviewIds ?? "",
      feedback.conversationCommentIds ?? "",
      feedback.unansweredThreads ?? "",
    ].join("\t") + "\n"
  );
}

// Arms o/n#1 over `lastSeenEntry` (and `previousWatermark`, for a re-arm) while
// the PR reads `stateLine`, then lets the loop poll until the stub supersedes it.
// `slotFiles` seeds further slot files by name; `extraEnv` reaches the arm.
function armOverFeedback(
  lastSeenEntry: object,
  stateLine: string,
  previousWatermark?: string,
  slotFiles: Record<string, string> = {},
  extraEnv: NodeJS.ProcessEnv = {},
): { slot: string; stdout: string } {
  const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
  writeFileSync(join(slot, "last_seen.json"), JSON.stringify({ "o/n#1": lastSeenEntry }));
  if (previousWatermark !== undefined) writeFileSync(join(slot, "watch-watermark.env"), previousWatermark);
  for (const [fileName, contents] of Object.entries(slotFiles)) writeFileSync(join(slot, fileName), contents);
  const stubDir = stubGhDir("OPEN", "", 0, slot);
  writeFileSync(join(stubDir, "state.tsv"), stateLine);
  const stdout = execFileSync(
    "bash",
    [armPath, "--slot", toBash(slot), "--repo", "o/n", "--pr", "1", "--base", "master"],
    {
      env: {
        ...process.env,
        PATH: `${stubDir}${delimiter}${process.env.PATH ?? ""}`,
        ...UNWINDOWED_LOOP_ENV,
        ...extraEnv,
      },
      encoding: "utf8",
      timeout: 60_000,
    },
  );
  return { slot: slot, stdout: stdout };
}

const drainLines = (stdout: string): string[] => stdout.split("\n").filter((line) => line.startsWith("DRAIN "));

// The 2026-11-12 incident on muggle-ai-prompt-service#1166: a conversation
// comment posted before the slot was bootstrapped, last_seen.json's handled
// watermark at 0. The drain asked for fix-ci and a rebase and nothing for the
// comment, and seeded CONV at the comment's own id, so no loop ever reported
// it through five rebase cycles.
describe.skipIf(!hasBash)("pr-watch-arm.sh feedback nobody handled", () => {
  const INCIDENT_COMMENT = 6809364360;
  const incidentEntry = { lastBodyReviewId: 0, lastConversationCommentId: 0, escalated_conversation_comment_ids: [] };
  const incidentState = feedbackStateLine({
    latestConversation: INCIDENT_COMMENT,
    conversationCommentIds: String(INCIDENT_COMMENT),
  });

  it("dispatches address-reviews for a pre-existing comment ahead of fix-ci and rebase", () => {
    const drain = drainLines(armOverFeedback(incidentEntry, incidentState).stdout);
    const feedbackIndex = drain.findIndex((line) => line.includes("dispatch address-reviews"));
    expect(drain[feedbackIndex]).toContain(`conversation=[${INCIDENT_COMMENT}]`);
    expect(feedbackIndex).toBeLessThan(drain.findIndex((line) => line.includes("dispatch fix-ci")));
    expect(feedbackIndex).toBeLessThan(drain.findIndex((line) => line.includes("dispatch rebase")));
    expect(drain).toContain(
      "DRAIN ci red at arm time — fix-ci not finished with head HEAD1, not floored: dispatch fix-ci after address-reviews",
    );
  }, 60_000);

  it("seeds the conversation floor below the comment, so the loop reports it", () => {
    const { slot, stdout } = armOverFeedback(incidentEntry, incidentState);
    expect(readSlotFile(slot, "watch-watermark.env")).toContain(`CONV=${INCIDENT_COMMENT - 1}\n`);
    expect(eventLines(stdout)).toContain(`EVENT pr=1 new conversation comment id=${INCIDENT_COMMENT}`);
  }, 60_000);

  // A slot already armed past the comment is lowered on its next arm.
  it("lowers a re-armed floor that already passed the comment", () => {
    const { slot } = armOverFeedback(incidentEntry, incidentState, conversationWatermark(INCIDENT_COMMENT));
    expect(readSlotFile(slot, "watch-watermark.env")).toContain(`CONV=${INCIDENT_COMMENT - 1}\n`);
  }, 60_000);

  it("floors a comment the cycle recorded as handled", () => {
    const { slot, stdout } = armOverFeedback({ ...incidentEntry, lastConversationCommentId: INCIDENT_COMMENT }, incidentState);
    expect(stdout).not.toContain("dispatch address-reviews");
    expect(stdout).toMatch(/not floored: dispatch fix-ci$/m);
    expect(readSlotFile(slot, "watch-watermark.env")).toContain(`CONV=${INCIDENT_COMMENT}\n`);
  }, 60_000);

  it("floors a comment the cycle escalated", () => {
    const { slot, stdout } = armOverFeedback(
      { ...incidentEntry, escalated_conversation_comment_ids: [INCIDENT_COMMENT] },
      incidentState,
    );
    expect(stdout).not.toContain("dispatch address-reviews");
    expect(readSlotFile(slot, "watch-watermark.env")).toContain(`CONV=${INCIDENT_COMMENT}\n`);
  }, 60_000);

  it("dispatches a body-only review above lastBodyReviewId and floors the review id below it", () => {
    const { slot, stdout } = armOverFeedback(
      incidentEntry,
      feedbackStateLine({ latestReview: 41, bodyOnlyReviewIds: "41" }),
    );
    expect(drainLines(stdout).find((line) => line.includes("dispatch address-reviews"))).toContain("reviews=[41]");
    expect(readSlotFile(slot, "watch-watermark.env")).toContain("REV=40\n");
    expect(eventLines(stdout)).toContain("EVENT pr=1 new submitted review id=41");
  }, 60_000);

  it("dispatches an unanswered thread's review and floors the comment id below it", () => {
    const { slot, stdout } = armOverFeedback(
      incidentEntry,
      feedbackStateLine({ latestReview: 57, latestComment: 112, threadIds: "T1", unansweredThreads: "112:57" }),
    );
    expect(drainLines(stdout).find((line) => line.includes("dispatch address-reviews"))).toContain("reviews=[57]");
    expect(readSlotFile(slot, "watch-watermark.env")).toContain("COM=111\n");
    expect(eventLines(stdout).some((line) => line.includes("id=112"))).toBe(true);
  }, 60_000);
});

// An earlier loop reported the comment, so watch-reported.env sits at its id,
// yet nobody answered it. The next loop read that as already told and stayed
// quiet; only the one-off drain line still named it.
describe.skipIf(!hasBash)("pr-watch-arm.sh feedback reported but never handled", () => {
  const COMMENT = 6809364360;
  const unhandledEntry = { lastBodyReviewId: 0, lastConversationCommentId: 0 };
  const commentState = feedbackStateLine({ latestConversation: COMMENT, conversationCommentIds: String(COMMENT) });
  const reportedPastComment = `REV=0\nCOM=0\nCONV=${COMMENT}\nTHREADS=""\nCIRED=""\nREBASED=""\nBLOCKED_CIDIGEST=""\nBLOCKED_FOR=""\n`;
  const commentEvent = `EVENT pr=1 new conversation comment id=${COMMENT}`;
  const OWNER = "reported-floor-owner";
  const preferences = { autoRebase: "always", maxCatchUpRebases: 20 };

  const rearmOverReported = (lastSeenEntry: object, slotFiles: Record<string, string> = {}, extraEnv: NodeJS.ProcessEnv = {}) =>
    armOverFeedback(
      lastSeenEntry,
      commentState,
      conversationWatermark(COMMENT),
      { "watch-reported.env": reportedPastComment, ...slotFiles },
      extraEnv,
    );

  // The slot as the owning session's Stop gate reads it after the arm.
  const owedFeedbackKinds = (slot: string): OwedWatchWorkKind[] => {
    writeFileSync(join(slot, "owner.json"), JSON.stringify({ session_id: OWNER }));
    writeFileSync(join(slot, "prs.json"), JSON.stringify([{ repo: "o/n", number: 1, url: "https://github.com/o/n/pull/1", head_sha: "HEAD1", state: "open" }]));
    return owedWorkInSlot(slot, "o-n-pr1", OWNER, preferences)
      .map((work) => work.kind)
      .filter((kind) => kind === OwedWatchWorkKind.ReviewFeedback);
  };

  it("re-reports the comment from the re-armed loop and keeps the Stop gate blocking on it", () => {
    const { slot, stdout } = rearmOverReported(unhandledEntry);
    expect(readSlotFile(slot, "watch-reported.env")).toContain(`CONV=${COMMENT}\n`);
    expect(eventLines(stdout)).toContain(commentEvent);
    expect(readSlotFile(slot, "watch-due.env")).toContain(`FEEDBACK_CONVERSATION="${COMMENT}"`);
    expect(owedFeedbackKinds(slot)).toEqual([OwedWatchWorkKind.ReviewFeedback]);
  }, 60_000);

  it("stays quiet on a comment the cycle recorded handled", () => {
    const { slot, stdout } = rearmOverReported({ ...unhandledEntry, lastConversationCommentId: COMMENT });
    expect(eventLines(stdout)).not.toContain(commentEvent);
    expect(readSlotFile(slot, "watch-due.env")).not.toContain(String(COMMENT));
    expect(owedFeedbackKinds(slot)).toEqual([]);
  }, 60_000);

  it("stays quiet on a comment the cycle escalated", () => {
    const { slot, stdout } = rearmOverReported({ ...unhandledEntry, escalated_conversation_comment_ids: [COMMENT] });
    expect(eventLines(stdout)).not.toContain(commentEvent);
    expect(owedFeedbackKinds(slot)).toEqual([]);
  }, 60_000);

  // The queued report already wakes the owner; re-reporting it on each service
  // arm would only restart the loop every tick.
  it("leaves the reported floor on a service arm while a report waits queued for the owner", () => {
    const { slot, stdout } = rearmOverReported(
      unhandledEntry,
      { "watch-service.queued.out": `${commentEvent}\n` },
      { MUGGLE_PR_WATCH_LISTENER: "muggle-watch" },
    );
    expect(eventLines(stdout)).not.toContain(commentEvent);
    expect(owedFeedbackKinds(slot)).toEqual([OwedWatchWorkKind.ReviewFeedback]);
  }, 60_000);
});

// A throwaway HOME with the watch QoS ledger switched back on, which the suite turns off everywhere else.
function watchQosHomeEnv(): { home: string; env: NodeJS.ProcessEnv } {
  const home = mkdtempSync(join(tmpdir(), "pr-watch-qos-home-"));
  return { home: home, env: { HOME: home, USERPROFILE: home, [WATCH_QOS_LEDGER_ENV_VAR]: "" } };
}

function watchQosLedgerOf(home: string): WatchQosLedgerRecord[] {
  const ledgerFile = join(home, ".muggle-ai", "telemetry", "watch-qos.jsonl");
  if (!existsSync(ledgerFile)) return [];
  return readFileSync(ledgerFile, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as WatchQosLedgerRecord);
}

describe.skipIf(!hasBash)("watch QoS records from the arm and the loop", () => {
  it("records watch-armed, and ci-red-observed for a head red at arm time, once each across re-arms", () => {
    const { home, env } = watchQosHomeEnv();
    armOverRedHead(undefined, env);
    armOverRedHead(undefined, env);
    const ledger = watchQosLedgerOf(home);
    expect(ledger.map((record) => record.signal).sort()).toEqual([WatchQosSignal.CiRedObserved, WatchQosSignal.WatchArmed].sort());
    expect(ledger.every((record) => record.detector === WatchQosDetector.WatchLoop)).toBe(true);
    expect(ledger.find((record) => record.signal === WatchQosSignal.CiRedObserved)?.headId).toMatch(/^[0-9a-f]{32}$/);
  }, 60_000);

  it("records ci-red-observed when the loop sees a head settle red", () => {
    const { home, env } = watchQosHomeEnv();
    const slot = seededSlot();
    runLoopOverSlot(slot, stubGhDir("OPEN", "unit:FAILURE", 1, slot), env);
    expect(watchQosLedgerOf(home).map((record) => record.signal)).toEqual([WatchQosSignal.CiRedObserved]);
  }, 60_000);

  it("writes nothing while the ledger is switched off", () => {
    const { home, env } = watchQosHomeEnv();
    armOverRedHead(undefined, { ...env, [WATCH_QOS_LEDGER_ENV_VAR]: "off" });
    expect(watchQosLedgerOf(home)).toEqual([]);
  }, 60_000);

  it("records watcher-down when the loop gives up with WATCH-FAIL", () => {
    const { home, env } = watchQosHomeEnv();
    const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
    let stdout = "";
    try {
      execFileSync("bash", [loopPath, "--slot", toBash(slot), "--repo", "o/n", "--pr", "1", "--base", "master"], {
        env: {
          ...process.env,
          ...env,
          PATH: `${stubGhDir()}${delimiter}${process.env.PATH ?? ""}`,
          MUGGLE_PR_WATCH_POLL_INTERVAL: "1",
          MUGGLE_PR_WATCH_MAX_UNSEEDED: "1",
          MUGGLE_PR_WATCH_MONITOR_WINDOW: "0",
        },
        encoding: "utf8",
        timeout: 60_000,
      });
    } catch (error: unknown) {
      stdout = String((error as { stdout?: string }).stdout ?? "");
    }
    expect(stdout).toContain("WATCH-FAIL pr=1");
    expect(watchQosLedgerOf(home).map((record) => record.signal)).toEqual([WatchQosSignal.WatcherDown]);
  }, 60_000);
});

const HELD_DRAIN_LINE = "DRAIN held for forward stages — ci red and branch standing not dispatched; reviews still wake";

// A watermark as arming seeds it for a PR with every floor at zero. The hold itself is never in it.
const CONV_FLOORED_WATERMARK = `${ZERO_FLOOR_WATERMARK}CONV=0\n`;

// Records in `slot`'s last_seen.json that the forward stages still own o/n#1.
const writeHeldLastSeen = (slot: string): void =>
  writeFileSync(join(slot, "last_seen.json"), JSON.stringify({ "o/n#1": { forward_stages_in_flight: true } }));

// A held PR's state line: only the walkthrough settled red, `mergeable` as given, `latestConversation` the newest
// human comment.
const heldStateLine = (mergeable = "MERGEABLE", latestConversation = 0, prState = "OPEN", headSha = "HEAD1"): string =>
  `${prState}\t${headSha}\tBASE1\t${mergeable}\t0\t0\t\t0\t1\tmuggle-walkthrough:FAILURE\tmuggle-walkthrough#1\t${latestConversation}\n`;

// Runs the loop over a slot seeded with `watermark` while the PR reads `stateLine`, until it reports or the stub
// supersedes it. Returns the slot, what the loop printed, and how many state reads it made.
function loopOverHeldSlot(stateLine: string, watermark = CONV_FLOORED_WATERMARK): { slot: string; stdout: string; stateReads: number } {
  const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
  writeFileSync(join(slot, "watch-watermark.env"), watermark);
  writeHeldLastSeen(slot);
  const stubDir = stubGhDir("OPEN", "", 0, slot);
  writeFileSync(join(stubDir, "state.tsv"), stateLine);
  const stdout = runLoopOverSlot(slot, stubDir);
  return { slot: slot, stdout: stdout, stateReads: stateReadsServed(stubDir) };
}

// A held PR (forward Stages 5.5-8 in flight) expects its walkthrough red: Stage 6 is about to run it. The tick already
// defers every cycle there, so a CI-red or rebase wake only spent a turn per head deferring it again.
describe.skipIf(!hasBash)("pr-watch arm and loop honor the forward-stages hold", () => {
  it("prints the held drain line instead of dispatching fix-ci, and copies no hold into the watermark", () => {
    const { slot, stdout } = armOverFeedback(
      { forward_stages_in_flight: true },
      heldStateLine(),
      undefined,
      {},
      { MUGGLE_PR_WATCH_MAX_LIFETIME: "1" },
    );
    expect(drainLines(stdout)).toContain(HELD_DRAIN_LINE);
    expect(stdout).not.toContain("dispatch fix-ci");
    expect(readSlotFile(slot, "watch-watermark.env")).not.toContain("FORWARD_HOLD");
    expect(eventLines(stdout)).toEqual([]);
  }, 60_000);

  it("dispatches no rebase for a held branch that conflicts with its base", () => {
    const { stdout } = armOverFeedback({ forward_stages_in_flight: true }, heldStateLine("CONFLICTING"));
    expect(drainLines(stdout)).toContain(HELD_DRAIN_LINE);
    expect(stdout).not.toContain("dispatch rebase");
    expect(eventLines(stdout)).toEqual([]);
  }, 60_000);

  it("dispatches fix-ci once the forward stages hand off", () => {
    const { slot, stdout } = armOverFeedback({ forward_stages_in_flight: false }, heldStateLine(), undefined, {}, {
      MUGGLE_PR_WATCH_MAX_LIFETIME: "1",
    });
    expect(readSlotFile(slot, "watch-watermark.env")).not.toContain("FORWARD_HOLD");
    expect(stdout).toMatch(/not floored: dispatch fix-ci$/m);
  }, 60_000);

  it("raises no settled-red and no rebase wake while held", () => {
    const { stdout, stateReads } = loopOverHeldSlot(heldStateLine("CONFLICTING"));
    expect(eventLines(stdout)).toEqual([]);
    expect(stateReads).toBe(STATE_READS_BEFORE_SUPERSEDE);
  }, 60_000);

  it("still wakes on a new conversation comment while held", () => {
    expect(eventLines(loopOverHeldSlot(heldStateLine("CONFLICTING", 9)).stdout)).toEqual([
      "EVENT pr=1 new conversation comment id=9",
    ]);
  }, 60_000);

  it("still reports the PR merging while held", () => {
    expect(loopOverHeldSlot(heldStateLine("MERGEABLE", 0, "MERGED")).stdout).toMatch(/^TERMINAL pr=1 state=MERGED/m);
  }, 60_000);
});

// Puts a gh in front of `stubDir`'s whose first state read rewrites `slot`'s last_seen.json to `releasedEntry`, the
// way the Stage 8 handoff lifts the hold while the loop is mid-run.
function handoffInFront(stubDir: string, slot: string, releasedEntry: object): string {
  const dir = mkdtempSync(join(tmpdir(), "pr-watch-gh-"));
  const releasedLastSeenPath = join(dir, "released-last_seen.json");
  writeFileSync(releasedLastSeenPath, JSON.stringify({ "o/n#1": releasedEntry }));
  const handoffMarkerPath = toBash(join(dir, "handed-off"));
  const gh = join(dir, "gh");
  writeFileSync(
    gh,
    [
      "#!/usr/bin/env bash",
      `if [ "$1" = "api" ] && [ "$2" = "graphql" ] && [ ! -f "${handoffMarkerPath}" ]; then`,
      `  touch "${handoffMarkerPath}"`,
      `  cp "${toBash(releasedLastSeenPath)}" "${toBash(join(slot, "last_seen.json"))}"`,
      "fi",
      `exec "${toBash(join(stubDir, "gh"))}" "$@"`,
      "",
    ].join("\n"),
  );
  chmodSync(gh, 0o755);
  return dir;
}

// Runs the loop over a held slot, armed by a release that still copied the hold into the watermark, whose first poll's
// read is when the handoff rewrites last_seen.json to `releasedEntry`. Returns what the loop printed.
function loopAcrossHandoff(stateLine: string, releasedEntry: object): string {
  const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
  writeFileSync(join(slot, "watch-watermark.env"), `${CONV_FLOORED_WATERMARK}FORWARD_HOLD="1"\n`);
  writeHeldLastSeen(slot);
  const stubDir = stubGhDir("OPEN", "", 0, slot);
  writeFileSync(join(stubDir, "state.tsv"), stateLine);
  return runLoopOverSlot(slot, handoffInFront(stubDir, slot, releasedEntry));
}

// The handoff lifts the hold by rewriting last_seen.json and finds the loop live, so it arms nothing. A loop that kept
// the hold it was armed with sat through conflicts, red CI and answered decisions for the rest of its lifetime.
describe.skipIf(!hasBash)("pr-watch-loop.sh releases a live held loop at the handoff", () => {
  it("wakes on the conflict on the first poll after last_seen.json drops the hold", () => {
    const events = eventLines(loopAcrossHandoff(heldStateLine("CONFLICTING"), { lastBodyReviewId: 0 }));
    expect(events).toContain("EVENT pr=1 branch conflicting with base key=HEAD1..BASE1");
    expect(events).toContain("EVENT pr=1 checks settled red head=HEAD1");
  }, 60_000);

  it("stays held while last_seen.json still holds", () => {
    expect(eventLines(loopAcrossHandoff(heldStateLine("CONFLICTING"), { forward_stages_in_flight: true }))).toEqual([]);
  }, 60_000);
});

// A base merged into a held branch from outside the cycle moves the head under a test run about to start. Stages 6
// and 7 test the live head, so the move is recorded for them and wakes nobody.
describe.skipIf(!hasBash)("pr-watch-loop.sh head move while held", () => {
  it("records the moved head without waking", () => {
    const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
    writeFileSync(join(slot, "watch-watermark.env"), CONV_FLOORED_WATERMARK);
    writeHeldLastSeen(slot);
    writeFileSync(join(slot, "watch-due.env"), 'HEAD="HEAD1"\nREBASE_DUE=""\nCI_RED_HEAD="HEAD1"\n');
    const stubDir = stubGhDir("OPEN", "", 0, slot);
    writeFileSync(join(stubDir, "state.tsv"), heldStateLine("MERGEABLE", 0, "OPEN", "HEAD2"));
    expect(eventLines(runLoopOverSlot(slot, stubDir))).toEqual([]);
    expect(readSlotFile(slot, "watch-due.env")).toContain('HELD_HEAD_MOVED="HEAD2"\n');
  }, 60_000);

  it("records nothing while the head holds still", () => {
    const { slot } = loopOverHeldSlot(heldStateLine());
    expect(readSlotFile(slot, "watch-due.env")).not.toContain("HELD_HEAD_MOVED");
  }, 60_000);

  it("records no head move for an unheld PR", () => {
    const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
    writeFileSync(join(slot, "watch-watermark.env"), `${ZERO_FLOOR_WATERMARK}CONV=0\n`);
    writeFileSync(join(slot, "watch-due.env"), 'HEAD="HEAD1"\nREBASE_DUE=""\nCI_RED_HEAD="HEAD1"\n');
    const stubDir = stubGhDir("OPEN", "", 0, slot);
    writeFileSync(join(stubDir, "state.tsv"), "OPEN\tHEAD2\tBASE1\tMERGEABLE\t0\t0\t\t0\t0\t\t\t0\n");
    runLoopOverSlot(slot, stubDir);
    expect(readSlotFile(slot, "watch-due.env")).not.toContain("HELD_HEAD_MOVED");
  }, 60_000);
});

const RATE_LIMIT_FILE = "rate-limit.json";
const DUE_WHILE_BLIND_FILE = "due-while-blind.env";

// A gh whose first `blindReads` state reads fail with `limitMessage` on stderr, the way gh reports HTTP 403, and whose
// reads after that serve `stateLine`. Its first good read snapshots the slot's watch-due.env into the stub dir, and
// the read after that hands the slot's lease to another PID. `gh api rate_limit` answers from `rateLimit` through the
// caller's `--jq`.
function stubRateLimitedGh(slot: string, blindReads: number, limitMessage: string, rateLimit: object, stateLine: string): string {
  const dir = mkdtempSync(join(tmpdir(), "pr-watch-gh-"));
  writeFileSync(join(dir, "state.tsv"), stateLine);
  writeFileSync(join(dir, RATE_LIMIT_FILE), JSON.stringify(rateLimit));
  const counterPath = toBash(join(dir, STATE_READS_FILE));
  const gh = join(dir, "gh");
  writeFileSync(
    gh,
    [
      "#!/usr/bin/env bash",
      'if [ "$1" = "auth" ]; then echo stub-token; exit 0; fi',
      'while [ $# -gt 0 ]; do case "$1" in graphql|rate_limit) endpoint="$1" ;; --jq) projection="$2" ;; esac; shift; done',
      'if [ "${endpoint-}" = "rate_limit" ]; then',
      `  jq -r "$projection" "${toBash(join(dir, RATE_LIMIT_FILE))}" | tr -d '\\r'`,
      "  exit 0",
      "fi",
      'if [ "${endpoint-}" = "graphql" ]; then',
      `  reads=$(( $(cat "${counterPath}" 2>/dev/null || echo 0) + 1 ))`,
      `  echo "$reads" > "${counterPath}"`,
      `  if [ "$reads" -le ${blindReads} ]; then echo "${limitMessage}" >&2; exit 1; fi`,
      `  [ "$reads" -eq ${blindReads + 1} ] && cp "${toBash(join(slot, "watch-due.env"))}" "${toBash(join(dir, DUE_WHILE_BLIND_FILE))}"`,
      `  [ "$reads" -ge ${blindReads + 2} ] && echo 0 > "${toBash(join(slot, "watch.pid"))}"`,
      `  cat "${toBash(join(dir, "state.tsv"))}"`,
      "  exit 0",
      "fi",
      "echo 0",
      "",
    ].join("\n"),
  );
  chmodSync(gh, 0o755);
  return dir;
}

const PRIMARY_LIMIT_MESSAGE = "gh: API rate limit exceeded for user ID 1. (HTTP 403)";
const SECONDARY_LIMIT_MESSAGE = "gh: You have exceeded a secondary rate limit. Please wait a few minutes. (HTTP 403)";
const spentGraphqlQuota = (): object => ({
  resources: {
    core: { remaining: 4000, reset: Math.floor(Date.now() / 1000) + 3000 },
    graphql: { remaining: 0, reset: Math.floor(Date.now() / 1000) - 5 },
  },
});

// Runs the loop over a zero-floor slot through `blindReads` rate-limited reads, then a read whose only news is
// conversation comment 9, with a failure budget a single counted failure would spend.
function loopThroughRateLimit(limitMessage: string, rateLimit: object, blindReads = 2): { slot: string; stubDir: string; stdout: string } {
  const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
  writeFileSync(join(slot, "watch-watermark.env"), `${ZERO_FLOOR_WATERMARK}CONV=0\n`);
  const stubDir = stubRateLimitedGh(slot, blindReads, limitMessage, rateLimit, conversationStateLine(9));
  const stdout = runLoopOverSlot(slot, stubDir, {
    MUGGLE_PR_WATCH_MAX_FETCH_FAILURES: "1",
    MUGGLE_PR_WATCH_SECONDARY_LIMIT_WAIT: "1",
  });
  return { slot: slot, stubDir: stubDir, stdout: stdout };
}

// A spent rate limit fails every poll until its reset. Polling on through it burned the quota meant to recover and
// counted each poll toward the give-up budget, so an hour's limit could end the watch.
describe.skipIf(!hasBash || !hasJq)("pr-watch-loop.sh rate limit", () => {
  it("sleeps through a spent quota without counting a failure, then reports what landed while blind", () => {
    const { slot, stubDir, stdout } = loopThroughRateLimit(PRIMARY_LIMIT_MESSAGE, spentGraphqlQuota());
    expect(stdout).not.toContain("WATCH-FAIL");
    expect(eventLines(stdout)).toEqual(["EVENT pr=1 new conversation comment id=9"]);
    const fetchLog = readSlotFile(slot, "watch-fetch.log");
    expect(fetchLog).not.toContain("fetch empty");
    expect(fetchLog).toMatch(/^BLIND pr=1 from=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ to=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/m);
    const dueWhileBlind = readFileSync(join(stubDir, DUE_WHILE_BLIND_FILE), "utf8");
    expect(dueWhileBlind).toMatch(/^BLIND_SINCE="\d+"$/m);
    expect(dueWhileBlind).toMatch(/^BLIND_UNTIL="\d+"$/m);
    expect(readSlotFile(slot, "watch-due.env")).not.toContain("BLIND_");
  }, 60_000);

  it("waits out a secondary limit the same way", () => {
    const quotaLeft = { resources: { core: { remaining: 4000, reset: 0 }, graphql: { remaining: 4000, reset: 0 } } };
    const { slot, stdout } = loopThroughRateLimit(SECONDARY_LIMIT_MESSAGE, quotaLeft, 1);
    expect(stdout).not.toContain("WATCH-FAIL");
    expect(eventLines(stdout)).toEqual(["EVENT pr=1 new conversation comment id=9"]);
    expect(readSlotFile(slot, "watch-fetch.log")).toMatch(/^BLIND pr=1 /m);
  }, 60_000);

  // Two failed reads: the loop retries once before it counts a failure.
  it("still counts a failure that is not a rate limit", () => {
    let stdout = "";
    try {
      loopThroughRateLimit("gh: Bad credentials (HTTP 401)", spentGraphqlQuota());
    } catch (error: unknown) {
      stdout = String((error as { stdout?: string }).stdout ?? "");
    }
    expect(stdout).toContain("WATCH-FAIL pr=1");
  }, 60_000);
});

// A quiet PR's state line on `headSha` whose decision fields carry `decisionTicks`, `decisionReplies` and
// `decisionIdReplies`.
const decisionStateLine = (decisionTicks: string, decisionReplies = "", headSha = "HEAD1", decisionIdReplies = ""): string =>
  `OPEN\t${headSha}\tBASE1\tMERGEABLE\t0\t0\t\t0\t0\t\t\t0\t\t\t\t${decisionTicks}\t${decisionReplies}\t${decisionIdReplies}\n`;

// A decision only the user can make waits on the PR; its answer must reach the session without anyone at the terminal.
describe.skipIf(!hasBash)("pr-watch decision answers", () => {
  it("seeds the open decisions arm-floors names into the watermark", () => {
    const { slot } = armOverFeedback(
      { decisions: { "e2e-repair": { state: "open", commentId: 500 }, "fix-ci": { state: "answered", commentId: 400 } } },
      decisionStateLine(""),
    );
    expect(readSlotFile(slot, "watch-watermark.env")).toContain('DECISIONS="e2e-repair:500"\n');
  }, 60_000);

  it("wakes once on a ticked answer, however many loops follow", () => {
    const watermark = `${CONV_FLOORED_WATERMARK}DECISIONS="e2e-repair:500"\n`;
    const { slot, stdout } = loopOverHeldSlot(decisionStateLine("e2e-repair:2:100"), watermark);
    expect(eventLines(stdout)).toEqual(["EVENT pr=1 decision answered id=e2e-repair choice=2"]);
    expect(readSlotFile(slot, "watch-reported.env")).toContain('DECISIONS_ANSWERED="e2e-repair"\n');
    const stubDir = stubGhDir("OPEN", "", 0, slot);
    writeFileSync(join(stubDir, "state.tsv"), decisionStateLine("e2e-repair:2:100"));
    expect(eventLines(runLoopOverSlot(slot, stubDir))).toEqual([]);
  }, 60_000);

  it("wakes on a /muggle reply while the PR is held", () => {
    const watermark = `${CONV_FLOORED_WATERMARK}DECISIONS="e2e-repair:500"\n`;
    expect(eventLines(loopOverHeldSlot(decisionStateLine("", "501:other:200"), watermark).stdout)).toEqual([
      "EVENT pr=1 decision answered id=e2e-repair choice=other",
    ]);
  }, 60_000);

  it("stays quiet on a decision nobody answered", () => {
    const watermark = `${CONV_FLOORED_WATERMARK}DECISIONS="e2e-repair:500"\n`;
    expect(eventLines(loopOverHeldSlot(decisionStateLine(""), watermark).stdout)).toEqual([]);
  }, 60_000);
});

const DOC_READS_FILE = "doc-reads";
const DOC_EXPRESSIONS_FILE = "doc-expressions";
const SPEC_PATH = "docs/specs/retry.md";

// A spec document whose `spec-q` block has `ticks` as its option lines.
const specDocument = (ticks: string): string =>
  [
    "# Retry design",
    "",
    "## Open decisions",
    "",
    "<!-- muggle-decision:v1 id=spec-q slot=s1 -->",
    "**Retry on a 5xx?**",
    "",
    ticks,
    "",
    "Answer by ticking one box in this file and committing it to `feature`, or reply `/muggle spec-q <n>` on the pull request.",
    "<!-- /muggle-decision id=spec-q -->",
    "",
  ].join("\n");

// A gh whose state reads serve `stateLine` and whose spec-file reads (a graphql call naming an `expression`) serve
// `documentText` through the caller's `--jq`, failing as gh does when that projection errors, counting each read and
// logging its expression. `isTruncated` marks the text as GitHub cut short. The loop watching `slot` steps down after
// STATE_READS_BEFORE_SUPERSEDE state reads.
function stubGhWithSpecDocument(stateLine: string, documentText: string, slot: string, isTruncated = false): string {
  const dir = mkdtempSync(join(tmpdir(), "pr-watch-gh-"));
  writeFileSync(join(dir, "state.tsv"), stateLine);
  const blobPath = join(dir, "blob.json");
  writeFileSync(blobPath, JSON.stringify({ data: { repository: { object: { text: documentText, isTruncated: isTruncated } } } }));
  const docReadsPath = toBash(join(dir, DOC_READS_FILE));
  const gh = join(dir, "gh");
  writeFileSync(
    gh,
    [
      "#!/usr/bin/env bash",
      'if [ "$1" = "auth" ]; then echo stub-token; exit 0; fi',
      'expression="" projection=""',
      'for arg in "$@"; do case "$arg" in expression=*) expression="${arg#expression=}" ;; esac; done',
      'while [ $# -gt 0 ]; do [ "$1" = "--jq" ] && projection="$2"; shift; done',
      'if [ -n "$expression" ]; then',
      `  echo $(( $(cat "${docReadsPath}" 2>/dev/null || echo 0) + 1 )) > "${docReadsPath}"`,
      `  echo "$expression" >> "${toBash(join(dir, DOC_EXPRESSIONS_FILE))}"`,
      `  jq -r "$projection" "${toBash(blobPath)}" 2>/dev/null | tr -d '\\r'`,
      '  exit "${PIPESTATUS[0]}"',
      "fi",
      'if [ -n "$projection" ]; then',
      ...supersedeAfterStateReads(dir, slot),
      `  cat "${toBash(join(dir, "state.tsv"))}"`,
      "  exit 0",
      "fi",
      "echo 0",
      "",
    ].join("\n"),
  );
  chmodSync(gh, 0o755);
  return dir;
}

const specFileReads = (stubDir: string): number => {
  const docReadsPath = join(stubDir, DOC_READS_FILE);
  return existsSync(docReadsPath) ? Number(readFileSync(docReadsPath, "utf8")) : 0;
};

// Runs the loop over a slot watching `watermarkDecisions` whose spec files were last read at `readHead` (none
// recorded when undefined), while the PR reads `stateLine` and the spec file holds `documentText`.
function loopOverSpecDecision(
  stateLine: string,
  documentText: string,
  readHead: string | undefined,
  watermarkDecisions = `DOC_DECISIONS="spec-q:${SPEC_PATH}"\n`,
  isTruncated = false,
): { slot: string; stubDir: string; stdout: string } {
  const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
  writeFileSync(join(slot, "watch-watermark.env"), `${CONV_FLOORED_WATERMARK}${watermarkDecisions}`);
  if (readHead !== undefined) writeFileSync(join(slot, "watch-doc-read.env"), `HEAD="${readHead}"\n`);
  const stubDir = stubGhWithSpecDocument(stateLine, documentText, slot, isTruncated);
  return { slot: slot, stubDir: stubDir, stdout: runLoopOverSlot(slot, stubDir) };
}

// A decision asked in the spec document is answered by a commit ticking its box, which moves the head. The loop reads
// the file only then, so a quiet PR costs no reads beyond its one state poll.
describe.skipIf(!hasBash || !hasJq)("pr-watch spec-document decisions", () => {
  it("arm writes DOC_DECISIONS for open spec records only", () => {
    const { slot } = armOverFeedback(
      {
        decisions: {
          "spec-q": { state: "open", commentId: 0, channel: "spec", documentPath: SPEC_PATH },
          "spec-done": { state: "answered", commentId: 0, channel: "spec", documentPath: SPEC_PATH },
          "e2e-repair": { state: "open", commentId: 500, channel: "pr" },
          "legacy-q": { state: "open", commentId: 400 },
          "chat-q": { state: "open", commentId: 0, channel: "chat" },
        },
      },
      decisionStateLine(""),
    );
    const watermark = readSlotFile(slot, "watch-watermark.env");
    expect(watermark).toContain(`DOC_DECISIONS="spec-q:${SPEC_PATH}"\n`);
    expect(watermark).toContain('DECISIONS="e2e-repair:500,legacy-q:400"\n');
  }, 60_000);

  it("a head move with one ticked box in the spec block reports decision answered", () => {
    const { slot, stubDir, stdout } = loopOverSpecDecision(
      decisionStateLine("", "", "HEAD2"),
      specDocument("- [ ] 1. Retry three times\n- [x] 2. Fail fast"),
      "HEAD1",
    );
    expect(eventLines(stdout)).toEqual(["EVENT pr=1 decision answered id=spec-q choice=2"]);
    expect(readFileSync(join(stubDir, DOC_EXPRESSIONS_FILE), "utf8")).toBe(`HEAD2:${SPEC_PATH}\n`);
    expect(readSlotFile(slot, "watch-reported.env")).toContain('DECISIONS_ANSWERED="spec-q"\n');
    expect(readSlotFile(slot, "watch-doc-read.env")).toBe('HEAD="HEAD2"\n');
  }, 60_000);

  it("text GitHub cut short is a failed read: no wake, and the head is read again", () => {
    const { slot, stdout } = loopOverSpecDecision(
      decisionStateLine("", "", "HEAD2"),
      specDocument("- [ ] 1. Retry three times\n- [x] 2. Fail fast"),
      "HEAD1",
      `DOC_DECISIONS="spec-q:${SPEC_PATH}"\n`,
      true,
    );
    expect(eventLines(stdout)).toEqual([]);
    expect(readSlotFile(slot, "watch-doc-read.env")).toBe('HEAD="HEAD1"\n');
  }, 60_000);

  it("two ticked boxes report nothing", () => {
    const { stubDir, stdout } = loopOverSpecDecision(
      decisionStateLine("", "", "HEAD2"),
      specDocument("- [x] 1. Retry three times\n- [X] 2. Fail fast"),
      "HEAD1",
    );
    expect(eventLines(stdout)).toEqual([]);
    expect(specFileReads(stubDir)).toBe(1);
  }, 60_000);

  it("no head move fetches no file", () => {
    const { stubDir, stdout } = loopOverSpecDecision(
      decisionStateLine(""),
      specDocument("- [ ] 1. Retry three times\n- [x] 2. Fail fast"),
      "HEAD1",
    );
    expect(eventLines(stdout)).toEqual([]);
    expect(stateReadsServed(stubDir)).toBe(STATE_READS_BEFORE_SUPERSEDE);
    expect(specFileReads(stubDir)).toBe(0);
  }, 60_000);

  it("reads each watched file once when no read is recorded yet", () => {
    const { stubDir, stdout } = loopOverSpecDecision(
      decisionStateLine(""),
      specDocument("- [ ] 1. Retry three times\n- [ ] 2. Fail fast"),
      undefined,
      `DOC_DECISIONS="spec-q:${SPEC_PATH},spec-r:${SPEC_PATH}"\n`,
    );
    expect(eventLines(stdout)).toEqual([]);
    expect(specFileReads(stubDir)).toBe(1);
  }, 60_000);

  it("wakes on an id-qualified reply without reading the file", () => {
    const { stubDir, stdout } = loopOverSpecDecision(
      decisionStateLine("", "", "HEAD2", "spec-q:1:300:501"),
      specDocument("- [ ] 1. Retry three times\n- [ ] 2. Fail fast"),
      "HEAD1",
    );
    expect(eventLines(stdout)).toEqual(["EVENT pr=1 decision answered id=spec-q choice=1"]);
    expect(specFileReads(stubDir)).toBe(0);
  }, 60_000);

  it("a bare /muggle reply still answers the newest PR-comment decision", () => {
    const { stdout } = loopOverSpecDecision(
      decisionStateLine("", "501:1:300"),
      specDocument("- [ ] 1. Retry three times\n- [ ] 2. Fail fast"),
      "HEAD1",
      `DECISIONS="e2e-repair:500"\nDOC_DECISIONS="spec-q:${SPEC_PATH}"\n`,
    );
    expect(eventLines(stdout)).toEqual(["EVENT pr=1 decision answered id=e2e-repair choice=1"]);
  }, 60_000);
});

// A gh answering the state query by running the caller's projection over a PR whose only conversation comments are
// the decision comment 500 and `replyBody` (comment 501, by a repo OWNER). `watchedSlot` ends a loop as stubGhDir's does.
function stubGhWithDecisionReply(replyBody: string, watchedSlot: string): string {
  const dir = mkdtempSync(join(tmpdir(), "pr-watch-gh-"));
  const snapshotPath = join(dir, "pr.json");
  const comment = (databaseId: number, body: string) => ({
    databaseId: databaseId,
    body: body,
    createdAt: "2026-12-01T02:00:00Z",
    lastEditedAt: null,
    authorAssociation: "OWNER",
    author: { __typename: "User", login: "owner" },
  });
  writeFileSync(
    snapshotPath,
    JSON.stringify({
      data: {
        repository: {
          pullRequest: {
            state: "OPEN",
            headRefOid: "HEAD1",
            baseRef: { target: { oid: "BASE1" } },
            mergeable: "MERGEABLE",
            author: { login: "owner" },
            commits: { nodes: [] },
            reviews: { nodes: [] },
            reviewThreads: { nodes: [] },
            comments: {
              nodes: [
                comment(500, "<!-- muggle-decision:v1 id=e2e-repair slot=s1 -->\n### Muggle AI needs a decision\n- [ ] 1. repair\n- [ ] 2. waive"),
                comment(501, replyBody),
              ],
            },
          },
        },
      },
    }),
  );
  const gh = join(dir, "gh");
  writeFileSync(
    gh,
    [
      "#!/usr/bin/env bash",
      'if [ "$1" = "auth" ]; then echo stub-token; exit 0; fi',
      'if [ "$1" = "api" ] && [ "$2" = "graphql" ]; then',
      '  while [ $# -gt 0 ]; do [ "$1" = "--jq" ] && projection="$2"; shift; done',
      ...supersedeAfterStateReads(dir, watchedSlot),
      `  jq -r "$projection" "${toBash(snapshotPath)}" | tr -d '\r'`,
      "  exit 0",
      "fi",
      "echo 0",
      "",
    ].join("\n"),
  );
  chmodSync(gh, 0o755);
  return dir;
}

// Arms o/n#1 over `lastSeenEntry` while the PR carries an OWNER's `/muggle 2` reply, then lets the loop poll.
function armOverDecisionReply(lastSeenEntry: object): string {
  const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
  writeFileSync(join(slot, "last_seen.json"), JSON.stringify({ "o/n#1": lastSeenEntry }));
  return execFileSync("bash", [armPath, "--slot", toBash(slot), "--repo", "o/n", "--pr", "1", "--base", "master"], {
    env: {
      ...process.env,
      PATH: `${stubGhWithDecisionReply("/muggle 2", slot)}${delimiter}${process.env.PATH ?? ""}`,
      ...UNWINDOWED_LOOP_ENV,
    },
    encoding: "utf8",
    timeout: 60_000,
  });
}

// A `/muggle` reply chooses an option; it is not feedback to address, so it must never wake as a conversation comment
// or dispatch address-reviews.
describe.skipIf(!hasBash || !hasJq)("pr-watch /muggle replies are decision answers only", () => {
  it("wakes only as the decision answer while the decision is watched", () => {
    const stdout = armOverDecisionReply({
      lastBodyReviewId: 0,
      lastConversationCommentId: 0,
      decisions: { "e2e-repair": { state: "open", commentId: 500 } },
    });
    expect(stdout).not.toContain("dispatch address-reviews");
    expect(eventLines(stdout)).toEqual(["EVENT pr=1 decision answered id=e2e-repair choice=2"]);
  }, 60_000);

  it("raises no wake at all when no decision is watched", () => {
    const stdout = armOverDecisionReply({ lastBodyReviewId: 0, lastConversationCommentId: 0 });
    expect(stdout).not.toContain("dispatch address-reviews");
    expect(eventLines(stdout)).toEqual([]);
  }, 60_000);

  it("raises no conversation wake for a reply landing after the arm", () => {
    const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
    writeFileSync(join(slot, "watch-watermark.env"), `${ZERO_FLOOR_WATERMARK}CONV=0\n`);
    expect(eventLines(runLoopOverSlot(slot, stubGhWithDecisionReply("/muggle 2", slot)))).toEqual([]);
  }, 60_000);
});

const TICKET_ISSUE_ID = "8d1f0c2e-3a4b-4c5d-9e6f-7a8b9c0d1e2f";
const NODE_RUNS_FILE = "node-runs";
const TICKET_WATERMARK = `${CONV_FLOORED_WATERMARK}TICKET_DECISIONS="t1:${TICKET_ISSUE_ID}"\n`;
// No key, so the shipped bundle never reaches Linear from a test.
const NO_LINEAR_KEY_ENV = { LINEAR_API_KEY: "" };

const openTicketRecord = (overrides: object = {}): object => ({
  state: "open",
  commentId: 0,
  options: ["Repair again", "Ship as is"],
  channel: "ticket",
  ticketIssueId: TICKET_ISSUE_ID,
  ticketCommentId: "comment-1",
  ...overrides,
});

// A `node` ahead of the real one in `stubDir` that logs each run's arguments and answers `ticket-answers` with
// `ticketAnswerLines`; every other script runs on the real node.
function stubTicketAnswersNode(stubDir: string, ticketAnswerLines: string): void {
  const answersPath = join(stubDir, "ticket-answers.out");
  writeFileSync(answersPath, ticketAnswerLines);
  const node = join(stubDir, "node");
  writeFileSync(
    node,
    [
      "#!/usr/bin/env bash",
      `echo "$*" >> "${toBash(join(stubDir, NODE_RUNS_FILE))}"`,
      `if [ "$2" = "ticket-answers" ]; then cat "${toBash(answersPath)}"; exit 0; fi`,
      `exec "${toBash(process.execPath)}" "$@"`,
      "",
    ].join("\n"),
  );
  chmodSync(node, 0o755);
}

const ticketAnswersRuns = (stubDir: string): string[] => {
  const nodeRunsPath = join(stubDir, NODE_RUNS_FILE);
  return existsSync(nodeRunsPath)
    ? readFileSync(nodeRunsPath, "utf8").split("\n").filter((line) => line.includes(" ticket-answers "))
    : [];
};

// Runs the loop over a slot seeded with `watermark` and a last_seen.json holding `lastSeenText` (none when null) while
// the PR stays quiet, `ticketAnswerLines` standing in for the bundle's `ticket-answers` unless it is undefined.
function loopOverTicketDecision(
  watermark: string,
  ticketAnswerLines?: string,
  lastSeenText: string | null = JSON.stringify({ "o/n#1": { decisions: { t1: openTicketRecord() } } }),
): { slot: string; stubDir: string; stdout: string } {
  const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
  writeFileSync(join(slot, "watch-watermark.env"), watermark);
  if (lastSeenText !== null) writeFileSync(join(slot, "last_seen.json"), lastSeenText);
  const stubDir = stubGhDir("OPEN", "", 0, slot);
  writeFileSync(join(stubDir, "state.tsv"), decisionStateLine(""));
  if (ticketAnswerLines !== undefined) stubTicketAnswersNode(stubDir, ticketAnswerLines);
  return { slot: slot, stubDir: stubDir, stdout: runLoopOverSlot(slot, stubDir, NO_LINEAR_KEY_ENV) };
}

// A decision asked on the Linear issue is answered there, where no PR poll sees it, so the loop asks the bundle.
describe.skipIf(!hasBash)("pr-watch ticket decisions", () => {
  it("arm writes TICKET_DECISIONS for open ticket records only", () => {
    const { slot } = armOverFeedback(
      {
        decisions: {
          t1: openTicketRecord(),
          "t-done": openTicketRecord({ state: "answered" }),
          "e2e-repair": { state: "open", commentId: 500 },
        },
      },
      decisionStateLine(""),
      undefined,
      {},
      NO_LINEAR_KEY_ENV,
    );
    const watermark = readSlotFile(slot, "watch-watermark.env");
    expect(watermark).toContain(`TICKET_DECISIONS="t1:${TICKET_ISSUE_ID}"\n`);
    expect(watermark).toContain('DECISIONS="e2e-repair:500"\n');
  }, 60_000);

  it("wakes once on an answer on the ticket, however many loops follow", () => {
    const { slot, stubDir, stdout } = loopOverTicketDecision(TICKET_WATERMARK, "ANSWERED id=t1 choice=2\n");
    expect(eventLines(stdout)).toEqual(["EVENT pr=1 decision answered id=t1 choice=2"]);
    expect(ticketAnswersRuns(stubDir)).toHaveLength(1);
    expect(ticketAnswersRuns(stubDir)[0]).toMatch(/ ticket-answers --pr-key o\/n#1$/);
    expect(readSlotFile(slot, "watch-reported.env")).toContain('DECISIONS_ANSWERED="t1"\n');

    const nextStubDir = stubGhDir("OPEN", "", 0, slot);
    writeFileSync(join(nextStubDir, "state.tsv"), decisionStateLine(""));
    stubTicketAnswersNode(nextStubDir, "ANSWERED id=t1 choice=2\n");
    expect(eventLines(runLoopOverSlot(slot, nextStubDir, NO_LINEAR_KEY_ENV))).toEqual([]);
  }, 60_000);

  it("logs an error to watch-fetch.log and keeps polling, reading Linear once in its first polls", () => {
    const { slot, stubDir, stdout } = loopOverTicketDecision(TICKET_WATERMARK);
    expect(eventLines(stdout)).toEqual([]);
    expect(stdout).not.toContain("WATCH-FAIL");
    expect(stateReadsServed(stubDir)).toBe(STATE_READS_BEFORE_SUPERSEDE);
    const errorLines = readSlotFile(slot, "watch-fetch.log").split("\n").filter((line) => line.includes("ERROR"));
    expect(errorLines).toHaveLength(1);
    expect(errorLines[0]).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ ERROR LINEAR_API_KEY is not set where this agent runs$/);
  }, 60_000);

  it.each([
    ["missing", null],
    ["not JSON", "{\"o/n#1\": {"],
  ])("logs that last_seen.json could not be read when it is %s, and wakes no one", (_label, lastSeenText) => {
    const { slot, stubDir, stdout } = loopOverTicketDecision(TICKET_WATERMARK, undefined, lastSeenText);
    expect(eventLines(stdout)).toEqual([]);
    expect(stdout).not.toContain("WATCH-FAIL");
    expect(stateReadsServed(stubDir)).toBe(STATE_READS_BEFORE_SUPERSEDE);
    expect(readSlotFile(slot, "watch-fetch.log")).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ ERROR could not read last_seen\.json$/m);
  }, 60_000);

  it("wakes on a PR reply naming the ticket decision while Linear holds no answer", () => {
    const slot = mkdtempSync(join(tmpdir(), "pr-watch-slot-"));
    writeFileSync(join(slot, "watch-watermark.env"), TICKET_WATERMARK);
    writeFileSync(join(slot, "last_seen.json"), JSON.stringify({ "o/n#1": { decisions: { t1: openTicketRecord() } } }));
    const stubDir = stubGhDir("OPEN", "", 0, slot);
    writeFileSync(join(stubDir, "state.tsv"), decisionStateLine("", "", "HEAD1", "t1:2:300:501"));
    stubTicketAnswersNode(stubDir, "");
    const stdout = runLoopOverSlot(slot, stubDir, NO_LINEAR_KEY_ENV);
    expect(eventLines(stdout)).toEqual(["EVENT pr=1 decision answered id=t1 choice=2"]);
    expect(readSlotFile(slot, "watch-reported.env")).toContain('DECISIONS_ANSWERED="t1"\n');
  }, 60_000);

  it("asks nothing while no ticket decision is watched", () => {
    const { stubDir, stdout } = loopOverTicketDecision(CONV_FLOORED_WATERMARK, "ANSWERED id=t1 choice=2\n");
    expect(eventLines(stdout)).toEqual([]);
    expect(ticketAnswersRuns(stubDir)).toEqual([]);
  }, 60_000);
});
