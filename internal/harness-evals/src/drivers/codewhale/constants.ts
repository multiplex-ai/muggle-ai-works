import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import { EVERY_EVAL_LEVEL, STANDALONE_SERVER_NAME_PATTERN } from "../../constants.js";
import type { IHarnessDriver } from "../types.js";

/** Codewhale version the evals install. */
export const CODEWHALE_VERSION = "0.10.3";

/** Codewhale (DeepSeek): `codewhale mcp list` reads `~/.codewhale/mcp.json`. */
export const CODEWHALE_DRIVER: IHarnessDriver = {
  hostId: HostId.Codewhale,
  levels: EVERY_EVAL_LEVEL,
  cliInstall: { command: `npm install -g codewhale@${CODEWHALE_VERSION}`, version: CODEWHALE_VERSION },
  configValidator: { executable: "codewhale", args: ["mcp", "list"], listedServerPattern: STANDALONE_SERVER_NAME_PATTERN },
};
