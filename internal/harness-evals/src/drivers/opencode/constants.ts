import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import { EVERY_EVAL_LEVEL, STANDALONE_SERVER_NAME_PATTERN } from "../../constants.js";
import type { IHarnessDriver } from "../types.js";

/** OpenCode version the evals install. */
export const OPENCODE_VERSION = "1.19.6";

/** OpenCode: `opencode mcp list` reads `$XDG_CONFIG_HOME/opencode/opencode.json`. */
export const OPENCODE_DRIVER: IHarnessDriver = {
  hostId: HostId.OpenCode,
  levels: EVERY_EVAL_LEVEL,
  cliInstall: { command: `npm install -g opencode-ai@${OPENCODE_VERSION}`, version: OPENCODE_VERSION },
  configValidator: { executable: "opencode", args: ["mcp", "list"], listedServerPattern: STANDALONE_SERVER_NAME_PATTERN },
};
