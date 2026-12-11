import type { HostId } from "../../../packages/mcps/src/shared/hosts/types.js";

/** How deep an eval exercises a harness: accepts Works' config, starts its server, or uses its skills. */
export enum EvalLevel {
  Install = "install",
  Load = "load",
  Use = "use",
}

/** A harness's verdict at one level. */
export enum EvalOutcome {
  Passed = "passed",
  Failed = "failed",
  Skipped = "skipped",
}

/** One run a plan asks for: a harness at one level, and the changed paths that pulled it in. */
export interface IEvalPlanEntry {
  hostId: HostId;
  level: EvalLevel;
  /** Use level only: run just the scenarios targeting these skills; absent means every scenario. */
  targetSkills?: string[];
  /** Changed paths, or the full-run reason, that put this run in the plan. */
  reasons: string[];
}

/** Every run an eval job owes for one change. */
export interface IEvalPlan {
  isFullRun: boolean;
  entries: IEvalPlanEntry[];
  /** Present when the plan is empty: why nothing runs. */
  scopedOutReason?: string;
}
