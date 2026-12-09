import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import { EVERY_EVAL_LEVEL, STANDALONE_SERVER_NAME_PATTERN } from "../../constants.js";
import type { IHarnessDriver } from "../types.js";

/** Qwen Code version the evals install. */
export const QWEN_CODE_VERSION = "0.28.4";

/** Alibaba Qwen Code: `qwen mcp list` reads `~/.qwen/settings.json`. */
export const QWEN_CODE_DRIVER: IHarnessDriver = {
  hostId: HostId.QwenCode,
  levels: EVERY_EVAL_LEVEL,
  cliInstall: { command: `npm install -g @qwen-code/qwen-code@${QWEN_CODE_VERSION}`, version: QWEN_CODE_VERSION },
  configValidator: { executable: "qwen", args: ["mcp", "list"], listedServerPattern: STANDALONE_SERVER_NAME_PATTERN },
};
