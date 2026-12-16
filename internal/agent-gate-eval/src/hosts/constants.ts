import { HostId } from "../../../../packages/mcps/src/shared/hosts/types.js";
import { codexUnsupportedFeatures } from "../codex-harness.js";
import { CODEX_RESULTS_INFIX } from "../constants.js";
import { EvalTargetKind } from "../types.js";
import { claudeCodeUnsupportedFeatures, describeClaudeCodeAgentModel, startClaudeCodeAgentSession } from "./claude-code.js";
import { describeCodexAgentModel, startCodexAgentSession } from "./codex.js";
import type { IAgentGateHostRunner } from "./types.js";

/** The harness an agent-gate run uses when `--host` names none. */
export const DEFAULT_AGENT_GATE_HOST_ID = HostId.ClaudeCode;

/** Every harness the agent-gate eval runs in, keyed by catalog host id. */
export const AGENT_GATE_HOST_RUNNERS: ReadonlyMap<HostId, IAgentGateHostRunner> = new Map<HostId, IAgentGateHostRunner>([
  [HostId.ClaudeCode, {
    supportedTargetKinds: [EvalTargetKind.Agent, EvalTargetKind.Skill],
    isModelPinOverridable: true,
    resultsFileInfix: "",
    unsupportedScenarioFeatures: claudeCodeUnsupportedFeatures,
    describeModel: describeClaudeCodeAgentModel,
    startSession: startClaudeCodeAgentSession,
  }],
  [HostId.Codex, {
    supportedTargetKinds: [EvalTargetKind.Agent],
    isModelPinOverridable: false,
    resultsFileInfix: CODEX_RESULTS_INFIX,
    unsupportedScenarioFeatures: codexUnsupportedFeatures,
    describeModel: describeCodexAgentModel,
    startSession: startCodexAgentSession,
  }],
]);
