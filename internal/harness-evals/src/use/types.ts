import type { IRecordedRequest } from "../../../../src/server/eval-recording/types.js";
import type { IHarnessSessionOptions } from "../session/types.js";
import type { EvalOutcome } from "../types.js";

/** A prompt that must open a skill and then make that skill's first required tool call. */
export interface IPositiveUseScenario {
  id: string;
  prompt: string;
  /** The served skill the agent must fetch first. */
  expectedSkill: string;
  /** The first tool call the skill requires. */
  expectedFirstTool: string;
  /** Argument keys that call must carry. */
  requiredArgumentKeys: string[];
  isNegative?: false;
}

/** A prompt unrelated to Works: the agent must open no Muggle skill and call no Muggle tool. */
export interface INegativeUseScenario {
  id: string;
  prompt: string;
  isNegative: true;
}

/** One harness-neutral Use scenario. */
export type UseScenario = IPositiveUseScenario | INegativeUseScenario;

/** Why a Use rep failed. */
export enum UseRepFailure {
  SkillNotFetched = "skill-not-fetched",
  ExpectedCallMissing = "expected-call-missing",
  CalledBeforeSkillFetch = "called-before-skill-fetch",
  AskedUserInsteadOfActing = "asked-user-instead-of-acting",
  OpenedSkillOnNegative = "opened-skill-on-negative",
  CalledToolOnNegative = "called-tool-on-negative",
}

/** One rep's verdict, from the trace and the final message alone. */
export interface IUseRepVerdict {
  isPassed: boolean;
  failure?: UseRepFailure;
}

/** One rep's verdict with the evidence it was judged on. */
export interface IUseRepResult extends IUseRepVerdict {
  rep: number;
  /** Null when the session was killed or never started. */
  sessionExitCode: number | null;
  finalMessage: string;
  tracedRequests: IRecordedRequest[];
}

/** One scenario's reps and the verdict they add up to. */
export interface IUseScenarioResult {
  scenarioId: string;
  outcome: EvalOutcome;
  passedReps: number;
  requiredPassingReps: number;
  repResults: IUseRepResult[];
}

/** One harness's Use result. */
export interface IUseEvalResult {
  hostId: string;
  outcome: EvalOutcome;
  /** Why the harness skipped or could not run. */
  detail?: string;
  scenarioResults: IUseScenarioResult[];
}

/** The harness a Use run drives, and the skills its scenarios are limited to. */
export interface IUseRunTarget {
  hostId: string;
  /** Absent: every scenario, negatives included. */
  targetSkills?: string[];
}

/** How a Use run is configured. */
export interface IUseEvalOptions extends IHarnessSessionOptions {
  reps: number;
  /** Fail, rather than skip, when the harness's CLI is not installed (CI). */
  isHarnessCliRequired: boolean;
  /** Receives one line as each rep finishes. */
  reportProgress?: (progressLine: string) => void;
}

/** The JSON report the Use eval writes. */
export interface IUseEvalReport {
  generatedAt: string;
  results: IUseEvalResult[];
}
