import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import type { IHarnessDriver } from "../types.js";
import { buildClaudeCodeHeadlessCommandLine, claudeCodeSkillOpenedBy, readClaudeCodeSession } from "./claude-code-session.js";

/**
 * Claude Code: Works arrives as a plugin, whose own evals cover install and load. `claude -p` runs a headless session
 * on the plugin the config dir holds, which the gate and routing evals drive.
 */
export const CLAUDE_CODE_DRIVER: IHarnessDriver = {
  hostId: HostId.ClaudeCode,
  headlessSession: {
    buildCommandLine: buildClaudeCodeHeadlessCommandLine,
    readSession: readClaudeCodeSession,
    skillOpenedBy: claudeCodeSkillOpenedBy,
  },
};
