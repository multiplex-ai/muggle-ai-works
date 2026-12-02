import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { judgeCase, overlayWatermark, runDeterministicCase } from "../src/caseRunner.js";
import { loadDeterministicCases, parseDeterministicCase } from "../src/caseLoader.js";
import { parseNeverBlockCliArgs } from "../src/cli-args.js";
import { DETERMINISTIC_CASES_PATH_SEGMENTS } from "../src/constants.js";
import { formatVerdictTable } from "../src/report.js";
import { githubSnapshotOf } from "../src/stubGh.js";
import type { DeterministicCase } from "../src/types.js";

const worksRoot = fileURLToPath(new URL("../../../", import.meta.url));
const scriptsDir = join(worksRoot, "plugin", "scripts");
const stateProjectionPath = join(scriptsDir, "pr-watch-state.jq");

function isOnPath(command: string, versionFlag: string): boolean {
  return spawnSync(command, [versionFlag], { stdio: "ignore" }).status === 0;
}
const hasBashAndJq = isOnPath("bash", "--version") && isOnPath("jq", "--version");

const QUIET_STATE_LINE = {
  state: "OPEN",
  head: "head1111aaaa",
  pendingChecks: 0,
  failedChecks: 1,
  redCheckRuns: "muggle-walkthrough#1",
  behindBy: 0,
  mergeable: "MERGEABLE",
  latestReview: 0,
  latestComment: 0,
  latestConversation: 0,
  unresolvedThreads: "",
};

// A held PR whose expected walkthrough settled red: nothing wakes, and the drain says why.
const heldRedCase: DeterministicCase = parseDeterministicCase(
  {
    id: "inline-held-red",
    pattern: "P09",
    description: "held PR, red walkthrough",
    lastSeen: { forward_stages_in_flight: true },
    watermark: { FORWARD_HOLD: "1" },
    poll: { stateLine: QUIET_STATE_LINE, rateLimited: false, decisionComments: [] },
    expect: { wake: "none", eventIncludes: [], drainIncludes: ["DRAIN held for forward stages"], dueIncludes: [] },
  },
  "inline",
);

// The same red head with nothing in flight: the loop's first poll reports it.
const unheldRedCase: DeterministicCase = parseDeterministicCase(
  {
    id: "inline-unheld-red",
    pattern: "P09",
    poll: { stateLine: QUIET_STATE_LINE, rateLimited: false },
    expect: { wake: "checks settled red", eventIncludes: ["head=head1111aaaa"], drainIncludes: ["dispatch fix-ci"], dueIncludes: ["CI_RED_HEAD=\"head1111aaaa\""] },
  },
  "inline",
);

describe("githubSnapshotOf", () => {
  it.skipIf(!hasBashAndJq)("projects back to the case's state line through the shipped projection", () => {
    const snapshotDir = mkdtempSync(join(tmpdir(), "never-block-snapshot-"));
    const snapshotPath = join(snapshotDir, "graphql.json");
    const poll = {
      stateLine: { ...QUIET_STATE_LINE, pendingChecks: 2, latestReview: 40, latestComment: 41, latestConversation: 42, unresolvedThreads: "T1;T2" },
      rateLimited: false,
      decisionComments: [],
      conversationComments: [],
    };
    writeFileSync(snapshotPath, JSON.stringify(githubSnapshotOf(poll)));
    const projected = execFileSync("jq", ["-r", "-f", stateProjectionPath, snapshotPath], { encoding: "utf8" }).replace(/\r?\n$/, "").split("\t");
    expect(projected.slice(0, 9)).toEqual(["OPEN", "head1111aaaa", "BASE1", "MERGEABLE", "40", "41", "T1;T2", "2", "1"]);
    expect(projected[10]).toBe("muggle-walkthrough#1");
    expect(projected[11]).toBe("42");
  });
});

describe("runDeterministicCase", () => {
  it.skipIf(!hasBashAndJq)("passes a held red head that wakes nobody", () => {
    const verdict = judgeCase(heldRedCase, runDeterministicCase(heldRedCase, scriptsDir));
    expect(verdict.failures).toEqual([]);
  }, 90_000);

  it.skipIf(!hasBashAndJq)("passes an unheld red head that wakes the owner, and fails it when no wake is expected", () => {
    const observation = runDeterministicCase(unheldRedCase, scriptsDir);
    expect(judgeCase(unheldRedCase, observation).failures).toEqual([]);
    const expectingQuiet = { ...unheldRedCase, expect: { ...unheldRedCase.expect, wake: "none" } };
    expect(judgeCase(expectingQuiet, observation).failures).toEqual([expect.stringContaining("expected no wake, the loop printed: EVENT pr=1 checks settled red")]);
  }, 90_000);
});

describe("judgeCase", () => {
  it("names every expectation the scripts missed", () => {
    const verdict = judgeCase(unheldRedCase, { drainOutput: "DRAIN pr=1", loopOutput: "", dueRecord: "", fetchLog: "", timedOutScript: "pr-watch-loop.sh" });
    expect(verdict.isPassed).toBe(false);
    expect(verdict.failures.map((failure) => failure.split(/[;:]/)[0])).toEqual([
      "pr-watch-loop.sh did not finish within 60000ms",
      'expected a wake line with "checks settled red"',
      'loop output lacks "head=head1111aaaa"',
      'arm drain lacks "dispatch fix-ci"',
      'watch-due.env lacks "CI_RED_HEAD="head1111aaaa""',
    ]);
  });
});

describe("overlayWatermark", () => {
  it("replaces the arm's keys the case names and keeps the rest", () => {
    expect(overlayWatermark('REV=5\nCIRED=""\nFORWARD_HOLD=""\n', { FORWARD_HOLD: "1", DECISIONS: "d1:9" })).toBe(
      'REV=5\nCIRED=""\nFORWARD_HOLD="1"\nDECISIONS="d1:9"\n',
    );
  });
});

describe("loadDeterministicCases", () => {
  function brainWith(cases: Record<string, unknown>): string {
    const brainDir = mkdtempSync(join(tmpdir(), "never-block-brain-"));
    const casesDir = join(brainDir, ...DETERMINISTIC_CASES_PATH_SEGMENTS);
    mkdirSync(casesDir, { recursive: true });
    for (const [fileName, contents] of Object.entries(cases)) writeFileSync(join(casesDir, fileName), JSON.stringify(contents));
    return brainDir;
  }
  const minimalCase = (id: string, pattern = "P09") => ({
    id: id,
    pattern: pattern,
    poll: { stateLine: QUIET_STATE_LINE },
    expect: { wake: "none" },
  });

  it("loads every case sorted by file, or the one --case names", () => {
    const brainDir = brainWith({ "b.json": minimalCase("b"), "a.json": minimalCase("a"), "notes.md": {} });
    expect(loadDeterministicCases(brainDir).map((loaded) => loaded.id)).toEqual(["a", "b"]);
    expect(loadDeterministicCases(brainDir, "b").map((loaded) => loaded.id)).toEqual(["b"]);
    expect(() => loadDeterministicCases(brainDir, "c")).toThrow(/no deterministic case with id "c"/);
  });

  it("refuses a pattern outside the inventory and a malformed state line", () => {
    expect(() => parseDeterministicCase(minimalCase("x", "P99"), "x.json")).toThrow(/not an inventory pattern id/);
    expect(() => parseDeterministicCase({ ...minimalCase("y"), poll: { stateLine: { ...QUIET_STATE_LINE, failedChecks: -1 } } }, "y.json")).toThrow(
      /failedChecks/,
    );
  });
});

describe("parseNeverBlockCliArgs and formatVerdictTable", () => {
  it("reads --brain-dir and --case, falling back to MUGGLE_BRAIN_DIR", () => {
    expect(parseNeverBlockCliArgs(["--case", "a"], { MUGGLE_BRAIN_DIR: "/b" }).caseId).toBe("a");
    expect(() => parseNeverBlockCliArgs([], {})).toThrow(/--brain-dir/);
    expect(() => parseNeverBlockCliArgs(["--brain-dir", "/b", "--wat", "x"], {})).toThrow(/unknown argument/);
  });

  it("prints one row per case and the totals", () => {
    const table = formatVerdictTable([
      { caseId: "a", pattern: "P09", isPassed: true, failures: [] },
      { caseId: "bb", pattern: "P08", isPassed: false, failures: ["missed"] },
    ]);
    expect(table).toBe("PASS  P09  a\nFAIL  P08  bb\n      - missed\n\n1/2 cases passed");
  });
});
