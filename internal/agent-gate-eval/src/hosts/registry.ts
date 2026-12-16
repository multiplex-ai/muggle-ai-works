import { resolveEvalHostId } from "../../../harness-evals/src/drivers/registry.js";
import type { HostId } from "../../../../packages/mcps/src/shared/hosts/types.js";
import { AGENT_GATE_HOST_RUNNERS, DEFAULT_AGENT_GATE_HOST_ID } from "./constants.js";
import type { IAgentGateHostRunner } from "./types.js";

/**
 * The harness a `--host` argument names, among those the agent-gate eval runs.
 * @throws When the argument names a harness the eval does not run.
 */
export function resolveAgentGateHostId (hostArgument: string | undefined): HostId {
  return resolveEvalHostId(hostArgument, [...AGENT_GATE_HOST_RUNNERS.keys()], DEFAULT_AGENT_GATE_HOST_ID);
}

/**
 * The agent-gate runner for a harness.
 * @throws When the eval does not run that harness.
 */
export function agentGateHostRunnerFor (hostId: HostId): IAgentGateHostRunner {
  const hostRunner = AGENT_GATE_HOST_RUNNERS.get(hostId);
  if (!hostRunner) throw new Error(`the agent-gate eval does not run in ${hostId}`);
  return hostRunner;
}
