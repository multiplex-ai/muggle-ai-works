import { describe, expect, it } from "vitest";

import { confirmationRepCount, gatePolicyFor } from "../src/gate-policy.js";
import { summarizeScenarioVerdicts } from "../src/suite-report.js";
import { EvalTargetKind, GatePolicyKind, type AgentRunVerdict, type GatePolicy } from "../src/types.js";

const RUNS_PER_ROUND = 3;
const NEVER_BLOCK_FILE_THRESHOLD = 0.8;

function rep(isPass: boolean): AgentRunVerdict {
  return {
    scenario: "s",
    pass: isPass,
    reasons: isPass ? [] : ["missed"],
    trace: { finalOutput: "", toolAttempts: [], askQuestionCount: 0 },
  };
}

function reps(outcomes: string): AgentRunVerdict[] {
  return [...outcomes].map((outcome) => rep(outcome === "P"));
}

interface SweepCase {
  firstRound: string;
  /** What the confirmation round returns, when the policy asks for one. */
  confirmationRound?: string;
}

/** Runs one sweep the way run.ts does: a first round, a confirmation round where the policy asks, then the verdict. */
function judgeSweep(gatePolicy: GatePolicy, sweepCases: SweepCase[]) {
  const reports = sweepCases.map((sweepCase) => {
    const firstRound = reps(sweepCase.firstRound);
    const confirmationReps = confirmationRepCount(gatePolicy, firstRound, RUNS_PER_ROUND);
    const confirmationRound = reps((sweepCase.confirmationRound ?? "").slice(0, confirmationReps));
    return summarizeScenarioVerdicts("s", [...firstRound, ...confirmationRound], gatePolicy, confirmationReps);
  });
  return { reports: reports, isGatePassing: reports.every((report) => report.passed) };
}

describe("skill suite gate policy", () => {
  const skillPolicy = gatePolicyFor(EvalTargetKind.Skill, NEVER_BLOCK_FILE_THRESHOLD);

  it("passes a sweep where one case misses 1 of 3 reps", () => {
    const sweep = judgeSweep(skillPolicy, [{ firstRound: "PPP" }, { firstRound: "PPF" }, { firstRound: "PPP" }]);
    expect(sweep.isGatePassing).toBe(true);
    expect(sweep.reports[1]).toMatchObject({ passes: 2, runs: 3, passed: true, confirmationRuns: 0 });
  });

  it("fails a case missing 3 of 3 without spending a confirmation round", () => {
    const sweep = judgeSweep(skillPolicy, [{ firstRound: "PPP" }, { firstRound: "FFF", confirmationRound: "PPP" }]);
    expect(sweep.isGatePassing).toBe(false);
    expect(sweep.reports[1]).toMatchObject({ passes: 0, runs: 3, passed: false, confirmationRuns: 0 });
  });

  it("passes a case at 1 of 3 whose confirmation round passes 3 of 3", () => {
    const sweep = judgeSweep(skillPolicy, [{ firstRound: "PFF", confirmationRound: "PPP" }]);
    expect(sweep.isGatePassing).toBe(true);
    expect(sweep.reports[0]).toMatchObject({ passes: 4, runs: 6, passed: true, confirmationRuns: 3 });
  });

  it("fails a case at 1 of 3 whose confirmation round misses a rep", () => {
    const sweep = judgeSweep(skillPolicy, [{ firstRound: "FPF", confirmationRound: "PFP" }]);
    expect(sweep.isGatePassing).toBe(false);
    expect(sweep.reports[0]).toMatchObject({ passes: 3, runs: 6, passed: false, confirmationRuns: 3 });
  });

  it("ignores the suite file's passThreshold", () => {
    expect(skillPolicy).toEqual({ kind: GatePolicyKind.MajorityWithConfirmation, passThreshold: null });
  });

  it("spends no confirmation round on a scenario whose every rep stopped on a usage limit", () => {
    const usageLimited = { ...rep(false), isInconclusive: true };
    expect(confirmationRepCount(skillPolicy, [usageLimited, usageLimited, usageLimited], RUNS_PER_ROUND)).toBe(0);
  });
});

describe("agent suite gate policy", () => {
  it("keeps the file's passThreshold and never confirms", () => {
    const agentPolicy = gatePolicyFor(EvalTargetKind.Agent, NEVER_BLOCK_FILE_THRESHOLD);
    expect(agentPolicy).toEqual({ kind: GatePolicyKind.Threshold, passThreshold: NEVER_BLOCK_FILE_THRESHOLD });
    const sweep = judgeSweep(agentPolicy, [{ firstRound: "PPF", confirmationRound: "PPP" }]);
    expect(sweep.isGatePassing).toBe(false);
    expect(sweep.reports[0].confirmationRuns).toBe(0);
  });

  it("falls back to PASS_THRESHOLD when the file sets none", () => {
    expect(gatePolicyFor(EvalTargetKind.Agent, undefined).passThreshold).toBe(0.8);
  });
});
