import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import { INSTALL_LEVEL_ONLY } from "../../constants.js";
import type { IHarnessDriver } from "../types.js";

/** Claude Desktop: a desktop app with no CLI, so Install validates by parsing its config. */
export const CLAUDE_DESKTOP_DRIVER: IHarnessDriver = {
  hostId: HostId.ClaudeDesktop,
  levels: INSTALL_LEVEL_ONLY,
};
