/** Aggregates a suite's rep verdicts into per-scenario pass rates and names its results file. */

import * as path from "node:path";

import { summarizeJudgedReps } from "../../skill-gate-eval/src/scenario-report.js";
import type { HostId } from "../../../packages/mcps/src/shared/hosts/types.js";
import { RESULTS_FILE_SUFFIX } from "./constants.js";
import { isPassingUnderPolicy } from "./gate-policy.js";
import { agentGateHostRunnerFor } from "./hosts/registry.js";
import type { AgentRunVerdict, AgentScenarioReport, GatePolicy, ScenarioSuite } from "./types.js";

function meanOf(values: number[]): number | null {
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * One scenario's pass rate over its conclusive reps, judged by the suite's gate policy, with a rep's mean
 * cost and time. A scenario with no conclusive rep fails: a usage limit is never evidence the target works.
 *
 * @param verdicts - Every rep the scenario ran, its confirmation round included.
 * @param confirmationRuns - How many of `verdicts` the confirmation round added.
 */
export function summarizeScenarioVerdicts(
  scenarioName: string,
  verdicts: AgentRunVerdict[],
  gatePolicy: GatePolicy,
  confirmationRuns = 0,
): AgentScenarioReport {
  const usages = verdicts.flatMap((verdict) => (verdict.usage ? [verdict.usage] : []));
  const judged = summarizeJudgedReps(scenarioName, verdicts, gatePolicy.passThreshold ?? 1);
  return {
    ...judged,
    passed: isPassingUnderPolicy(gatePolicy, judged.passes, judged.runs),
    meanCostUsd: meanOf(usages.map((usage) => usage.costUsd)),
    meanDurationMs: meanOf(usages.map((usage) => usage.durationMs)),
    confirmationRuns: confirmationRuns,
    isCarriedForward: false,
  };
}

/**
 * A suite's results file name. It ends in `.results.json`, so CI's scenario loop and the coverage test skip it.
 *
 * Output shape: `muggle-do.handoff.results.json`, or `<stem>.codex.results.json` under Codex.
 */
export function suiteResultsFileName(suiteStem: string, host: HostId): string {
  return `${suiteStem}${agentGateHostRunnerFor(host).resultsFileInfix}${RESULTS_FILE_SUFFIX}`;
}

/** Where a suite's results land: beside its scenario file. Output shape: `<dir>/muggle-do.handoff.results.json`. */
export function suiteResultsPath(suite: ScenarioSuite, host: HostId): string {
  return path.join(path.dirname(suite.filePath), suiteResultsFileName(suite.stem, host));
}
