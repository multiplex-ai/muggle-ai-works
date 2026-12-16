import type { CodexLoginPool } from "../../../harness-evals/src/drivers/codex/codex-login-pool/codex-login-pool.js";
import type { AgentRunVerdict, AgentScenario, EvalTargetKind, TargetDefinition } from "../types.js";

/** What a harness needs to start a run's reps. */
export interface IAgentGateHostSessionOptions {
  /** A home the eval may own, for a harness that keeps one; unset, the harness makes a fresh one. */
  harnessHome?: string;
  /** `--model`: for a harness that runs its own session model, the model to run. */
  model?: string;
  /** `key=value` config overrides for a harness that takes them. */
  configOverrides: string[];
}

/** A run's reps in a harness: how each rep runs, and the login pool it rotates through. */
export interface IAgentGateHostSession {
  loginPool: CodexLoginPool | null;
  runRep: (definition: TargetDefinition, scenario: AgentScenario, onEvent?: (event: unknown) => void) => Promise<AgentRunVerdict>;
}

/** Everything harness-specific the agent-gate eval does, so its run, plan and reports never name a harness. */
export interface IAgentGateHostRunner {
  /** The target kinds the harness can run. */
  supportedTargetKinds: readonly EvalTargetKind[];
  /** Whether `--model` overrides a target's pinned model; otherwise it names the harness's session model. */
  isModelPinOverridable: boolean;
  /** Sits before the results suffix in a suite's results file, so no harness overwrites another's. */
  resultsFileInfix: string;
  /** What a scenario asks for that the harness cannot run; empty when it can run it. */
  unsupportedScenarioFeatures: (scenario: AgentScenario) => string[];
  /** The model a rep runs on, for the run's start line. */
  describeModel: (definition: TargetDefinition, model: string | undefined) => string;
  startSession: (options: IAgentGateHostSessionOptions) => IAgentGateHostSession;
}
