import { HostId } from "../../../../packages/mcps/src/shared/hosts/types.js";
import { startClaudeCodeGateSession } from "./claude-code.js";
import { startCodexGateSession } from "./codex.js";
import type { ISkillGateHostRunner } from "./types.js";

/** The harness a skill-gate run uses when `--host` names none. */
export const DEFAULT_SKILL_GATE_HOST_ID = HostId.ClaudeCode;

/** Every harness the skill-gate eval runs in, keyed by catalog host id. */
export const SKILL_GATE_HOST_RUNNERS: ReadonlyMap<HostId, ISkillGateHostRunner> = new Map<HostId, ISkillGateHostRunner>([
  [HostId.ClaudeCode, {
    isSkillModelPinHonored: true,
    resultsFileName: "results.json",
    reportTitle: "### 🚪 Skill gate eval",
    startSession: startClaudeCodeGateSession,
  }],
  [HostId.Codex, {
    isSkillModelPinHonored: false,
    resultsFileName: "results.codex.json",
    reportTitle: "### 🚪 Skill gate eval — Codex",
    startSession: startCodexGateSession,
  }],
]);
