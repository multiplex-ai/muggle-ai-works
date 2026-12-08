import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import { EVERY_EVAL_LEVEL, STANDALONE_SERVER_NAME_PATTERN } from "../../constants.js";
import type { IHarnessDriver } from "../types.js";

/** Gemini CLI version the evals install. */
export const GEMINI_CLI_VERSION = "0.70.0";

/** Google Gemini CLI: `gemini mcp list` reads `~/.gemini/settings.json`. */
export const GEMINI_CLI_DRIVER: IHarnessDriver = {
  hostId: HostId.GeminiCli,
  levels: EVERY_EVAL_LEVEL,
  cliInstall: { command: `npm install -g @google/gemini-cli@${GEMINI_CLI_VERSION}`, version: GEMINI_CLI_VERSION },
  configValidator: { executable: "gemini", args: ["mcp", "list"], listedServerPattern: STANDALONE_SERVER_NAME_PATTERN },
};
