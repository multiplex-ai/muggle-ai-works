import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HostId } from "../../../packages/mcps/src/shared/hosts/types.js";
import { loadCarriedReports } from "../src/carry-forward.js";
import { parseEvalCliArgs } from "../src/cli-args.js";
import { planSuites } from "../src/plan-suites.js";
import { GatePolicyKind } from "../src/types.js";

const SKILLS_DIR = path.resolve(__dirname, "../../../plugin/skills");
const SUITE_STEM = "muggle-do.carry";

let tmpDir: string;
let scenariosDir: string;
let carryForwardDir: string;

function scenarioReport(name: string, isPassed: boolean) {
  return {
    name: name,
    runs: 3,
    passes: isPassed ? 3 : 0,
    passRate: isPassed ? 1 : 0,
    passed: isPassed,
    inconclusiveRuns: 0,
    failureReasons: isPassed ? [] : ["missed"],
    meanCostUsd: 0.5,
    meanDurationMs: 60_000,
  };
}

function writeEarlierResults(scenarios: ReturnType<typeof scenarioReport>[]): void {
  fs.writeFileSync(
    path.join(carryForwardDir, `${SUITE_STEM}.results.json`),
    JSON.stringify({ suite: SUITE_STEM, scenarios: scenarios }),
  );
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-gate-eval-carry-"));
  scenariosDir = path.join(tmpDir, "scenarios");
  carryForwardDir = path.join(tmpDir, "attempt-1");
  fs.mkdirSync(scenariosDir);
  fs.mkdirSync(carryForwardDir);
  fs.writeFileSync(
    path.join(scenariosDir, `${SUITE_STEM}.json`),
    JSON.stringify({
      target: { kind: "skill", name: "muggle-do" },
      passThreshold: 0.8,
      scenarios: ["passed-before", "failed-before", "new-case"].map((name) => ({
        name: name,
        prompt: "p",
        expect: { outputContains: ["x"] },
      })),
    }),
  );
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("loadCarriedReports", () => {
  it("carries only the scenarios the earlier attempt passed, marked as carried", () => {
    writeEarlierResults([scenarioReport("passed-before", true), scenarioReport("failed-before", false)]);
    const carried = loadCarriedReports(carryForwardDir, SUITE_STEM, HostId.ClaudeCode);
    expect([...carried.keys()]).toEqual(["passed-before"]);
    expect(carried.get("passed-before")).toMatchObject({ passed: true, isCarriedForward: true, confirmationRuns: 0 });
  });

  it("carries nothing for a suite the earlier attempt left no results for", () => {
    expect(loadCarriedReports(carryForwardDir, SUITE_STEM, HostId.ClaudeCode).size).toBe(0);
  });
});

describe("planSuites with --carry-forward", () => {
  const planArgs = (extraArgs: string[]) =>
    parseEvalCliArgs(["--scenarios-dir", scenariosDir, "--skills-dir", SKILLS_DIR, ...extraArgs]);

  it("skips the scenarios an earlier attempt passed and reports them as carried", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    writeEarlierResults([scenarioReport("passed-before", true), scenarioReport("failed-before", false)]);
    const [planned] = planSuites(planArgs(["--carry-forward", carryForwardDir]));
    expect(planned.scenarios.map((scenario) => scenario.name)).toEqual(["failed-before", "new-case"]);
    expect(planned.carriedReports.map((report) => report.name)).toEqual(["passed-before"]);
    expect(planned.gatePolicy.kind).toBe(GatePolicyKind.MajorityWithConfirmation);
  });

  it("keeps a suite whose every scenario is carried, with nothing left to run", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    writeEarlierResults(["passed-before", "failed-before", "new-case"].map((name) => scenarioReport(name, true)));
    const [planned] = planSuites(planArgs(["--carry-forward", carryForwardDir]));
    expect(planned.scenarios).toEqual([]);
    expect(planned.carriedReports).toHaveLength(3);
  });

  it("runs every scenario without --carry-forward, logging that the skill suite's passThreshold is ignored", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const [planned] = planSuites(planArgs([]));
    expect(planned.scenarios).toHaveLength(3);
    expect(planned.carriedReports).toEqual([]);
    expect(logged.mock.calls.flat().join("\n")).toContain("ignoring passThreshold 0.8");
  });
});
