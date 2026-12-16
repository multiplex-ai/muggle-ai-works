import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import type { IHarnessDriver } from "../types.js";
import { buildCodexHeadlessCommandLine, codexSkillOpenedBy, readCodexSession } from "./codex-session.js";
import { CODEX_TOOL_CALL_TRACE_ENV_VAR } from "./session-constants.js";

/**
 * OpenAI Codex: Works arrives as a plugin, whose own evals cover install and load. `codex exec` runs a headless
 * session; its tool calls reach the eval through the tracer hook (`tool-call-tracer.mjs`) the eval installs in the
 * Codex home it runs under.
 */
export const CODEX_DRIVER: IHarnessDriver = {
  hostId: HostId.Codex,
  headlessSession: {
    buildCommandLine: buildCodexHeadlessCommandLine,
    toolCallTraceEnvVar: CODEX_TOOL_CALL_TRACE_ENV_VAR,
    readSession: readCodexSession,
    skillOpenedBy: codexSkillOpenedBy,
  },
};
