import { runScenarioOnce } from "../harness.js";
import type { ISkillGateHostSession } from "./types.js";

/** Claude Code reps: each an in-process agent SDK session, on the subscription the environment carries. */
export function startClaudeCodeGateSession (): ISkillGateHostSession {
  return { loginPool: null, runRep: runScenarioOnce };
}
