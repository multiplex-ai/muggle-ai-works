import { resolveEvalHostId } from "../../../harness-evals/src/drivers/registry.js";
import type { HostId } from "../../../../packages/mcps/src/shared/hosts/types.js";
import { DEFAULT_SKILL_GATE_HOST_ID, SKILL_GATE_HOST_RUNNERS } from "./constants.js";
import type { ISkillGateHostRunner } from "./types.js";

/**
 * The harness a `--host` argument names, among those the skill-gate eval runs.
 * @throws When the argument names a harness the eval does not run.
 */
export function resolveSkillGateHostId (hostArgument: string | undefined): HostId {
  return resolveEvalHostId(hostArgument, [...SKILL_GATE_HOST_RUNNERS.keys()], DEFAULT_SKILL_GATE_HOST_ID);
}

/**
 * The skill-gate runner for a harness.
 * @throws When the eval does not run that harness.
 */
export function skillGateHostRunnerFor (hostId: HostId): ISkillGateHostRunner {
  const hostRunner = SKILL_GATE_HOST_RUNNERS.get(hostId);
  if (!hostRunner) throw new Error(`the skill-gate eval does not run in ${hostId}`);
  return hostRunner;
}
