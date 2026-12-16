import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import { STANDALONE_SERVER_NAME_PATTERN } from "../../constants.js";
import type { IHarnessDriver } from "../types.js";
import {
  buildGeminiHeadlessCommandLine,
  geminiSkillOpenedBy,
  readGeminiSession,
  renderGeminiTrustedFolders,
} from "./gemini-cli-session.js";
import {
  GEMINI_API_KEY_ENV_VAR,
  GEMINI_CLI_EXECUTABLE,
  GEMINI_MCP_LIST_ARGS,
  GEMINI_TRUSTED_FOLDERS_SEGMENTS,
} from "./session-constants.js";

/** Gemini CLI version the evals install. */
export const GEMINI_CLI_VERSION = "0.70.0";

/**
 * Google Gemini CLI: `gemini mcp list` reads `~/.gemini/settings.json` and, in a trusted workspace, connects each
 * server (`✓ muggle: … (stdio) - Connected`); `gemini -p` runs a headless session on `GEMINI_API_KEY`.
 */
export const GEMINI_CLI_DRIVER: IHarnessDriver = {
  hostId: HostId.GeminiCli,
  cliInstall: { command: `npm install -g @google/gemini-cli@${GEMINI_CLI_VERSION}`, version: GEMINI_CLI_VERSION },
  configValidator: { executable: GEMINI_CLI_EXECUTABLE, args: GEMINI_MCP_LIST_ARGS, listedServerPattern: STANDALONE_SERVER_NAME_PATTERN },
  load: {
    executable: GEMINI_CLI_EXECUTABLE,
    args: GEMINI_MCP_LIST_ARGS,
    connectedServerPattern: `${STANDALONE_SERVER_NAME_PATTERN}.*\\s-\\s*Connected\\s*$`,
  },
  headlessSession: {
    buildCommandLine: buildGeminiHeadlessCommandLine,
    readSession: readGeminiSession,
    skillOpenedBy: geminiSkillOpenedBy,
  },
  use: { credentialEnvVar: GEMINI_API_KEY_ENV_VAR },
  workspaceTrust: { homeRelativeSegments: GEMINI_TRUSTED_FOLDERS_SEGMENTS, renderFileText: renderGeminiTrustedFolders },
};
