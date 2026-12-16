import { runAgentScenarioOnce } from "../harness.js";
import type { AgentScenario, TargetDefinition } from "../types.js";
import type { IAgentGateHostSession } from "./types.js";

/** Claude Code reps: each an in-process agent SDK session, on the subscription the environment carries. */
export function startClaudeCodeAgentSession (): IAgentGateHostSession {
  return {
    loginPool: null,
    runRep: (definition, scenario, onEvent) => runAgentScenarioOnce({ definition: definition, scenario: scenario }, onEvent),
  };
}

/** A Claude Code rep runs on the target's own model, which `--model` already resolved into the definition. */
export function describeClaudeCodeAgentModel (definition: TargetDefinition): string {
  return definition.model;
}

/** Claude Code runs every scenario feature. */
export function claudeCodeUnsupportedFeatures (_scenario: AgentScenario): string[] {
  return [];
}
