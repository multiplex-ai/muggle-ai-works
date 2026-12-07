/**
 * How a suite's reps become a scenario verdict, for every target kind. A skill
 * suite passes a scenario at a strict majority of its conclusive reps, and gives
 * a scenario below it one confirmation round of the same rep count when the
 * pooled reps can still reach it: at 3 reps, 1/3 then 3/3 passes (4/6), 0/3
 * fails at once. One stray rep then no longer turns a sweep red, while a
 * scenario the skill consistently gets wrong still does. An agent suite keeps
 * its file's `passThreshold`: it gates a required check that is not flaky.
 */

import { PASS_THRESHOLD } from "../../skill-gate-eval/src/constants.js";
import { EvalTargetKind, GatePolicyKind, type AgentRunVerdict, type GatePolicy } from "./types.js";

/** The gate policy for a suite of `targetKind`, given its file's `passThreshold`, which a skill suite ignores. */
export function gatePolicyFor(targetKind: EvalTargetKind, filePassThreshold: number | undefined): GatePolicy {
  if (targetKind === EvalTargetKind.Skill) {
    return { kind: GatePolicyKind.MajorityWithConfirmation, passThreshold: null };
  }
  return { kind: GatePolicyKind.Threshold, passThreshold: filePassThreshold ?? PASS_THRESHOLD };
}

/** Whether `passes` of `conclusiveRuns` pass under `policy`. No conclusive rep never passes. */
export function isPassingUnderPolicy(policy: GatePolicy, passes: number, conclusiveRuns: number): boolean {
  if (conclusiveRuns === 0) return false;
  if (policy.kind === GatePolicyKind.MajorityWithConfirmation) return passes * 2 > conclusiveRuns;
  return passes / conclusiveRuns >= (policy.passThreshold ?? PASS_THRESHOLD);
}

/**
 * How many confirmation reps a scenario earns from its first round: `runsPerRound`
 * when its policy confirms, it fell short of passing, and the pooled reps could
 * still pass; else 0. A round with no conclusive rep earns none.
 */
export function confirmationRepCount(
  policy: GatePolicy,
  firstRoundVerdicts: AgentRunVerdict[],
  runsPerRound: number,
): number {
  if (policy.kind !== GatePolicyKind.MajorityWithConfirmation) return 0;
  const conclusiveReps = firstRoundVerdicts.filter((verdict) => !verdict.isInconclusive);
  const passes = conclusiveReps.filter((verdict) => verdict.pass).length;
  if (conclusiveReps.length === 0 || isPassingUnderPolicy(policy, passes, conclusiveReps.length)) return 0;
  const isMajorityReachable = isPassingUnderPolicy(policy, passes + runsPerRound, conclusiveReps.length + runsPerRound);
  return isMajorityReachable ? runsPerRound : 0;
}

/** One line naming the policy, for logs and reports. Output shape: `strict majority + 1 confirmation round`, or `≥80%`. */
export function describeGatePolicy(policy: GatePolicy): string {
  if (policy.kind === GatePolicyKind.MajorityWithConfirmation) return "strict majority + 1 confirmation round";
  return `≥${((policy.passThreshold ?? PASS_THRESHOLD) * 100).toFixed(0)}%`;
}
