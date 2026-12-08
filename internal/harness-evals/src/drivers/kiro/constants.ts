import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import { EVERY_EVAL_LEVEL, STANDALONE_SERVER_NAME_PATTERN } from "../../constants.js";
import type { IHarnessDriver } from "../types.js";

/** Kiro CLI version the evals install. */
export const KIRO_CLI_VERSION = "3.8.2";

/** Kiro: the editor and Kiro CLI share `~/.kiro/settings/mcp.json`, which `kiro-cli mcp list` reads. */
export const KIRO_DRIVER: IHarnessDriver = {
  hostId: HostId.Kiro,
  levels: EVERY_EVAL_LEVEL,
  cliInstall: {
    command: `curl -fsSL https://cli.kiro.dev/install | bash -s -- --version ${KIRO_CLI_VERSION} --force --no-modify-path`,
    version: KIRO_CLI_VERSION,
  },
  configValidator: { executable: "kiro-cli", args: ["mcp", "list"], listedServerPattern: STANDALONE_SERVER_NAME_PATTERN },
};
