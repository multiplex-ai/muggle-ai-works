import type { CodexLoginPool } from "../../../harness-evals/src/drivers/codex/codex-login-pool/codex-login-pool.js";
import type { RunOptions, RunVerdict } from "../types.js";

/** What a harness needs to start one scenario file's reps. */
export interface ISkillGateHostSessionOptions {
  scenarioFilePath: string;
  /** The scenario file's `fixturesPath`, relative to it. */
  fixturesPath: string;
  /** A home the eval may own, for a harness that keeps one; unset, the harness makes a fresh one. */
  harnessHome?: string;
  /** "" runs the harness's default model. */
  model: string;
  /** `key=value` config overrides for a harness that takes them. */
  configOverrides: string[];
}

/** One scenario file's reps in a harness: how each rep runs, and the login pool it rotates through. */
export interface ISkillGateHostSession {
  loginPool: CodexLoginPool | null;
  runRep: (runOptions: RunOptions, onEvent?: (event: unknown) => void) => Promise<RunVerdict>;
}

/** Everything harness-specific the skill-gate eval does, so its run and report never name a harness. */
export interface ISkillGateHostRunner {
  /** Whether a skill's `model:` frontmatter picks the run's model; a harness that runs every skill on its session's model ignores it. */
  isSkillModelPinHonored: boolean;
  /** Where this harness's results land beside a gate's scenarios.json, so no harness overwrites another's. */
  resultsFileName: string;
  /** The heading of this harness's markdown report. */
  reportTitle: string;
  startSession: (options: ISkillGateHostSessionOptions) => ISkillGateHostSession;
}
