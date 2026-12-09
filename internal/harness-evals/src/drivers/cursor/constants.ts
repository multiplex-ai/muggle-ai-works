import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import { INSTALL_LEVEL_ONLY } from "../../constants.js";
import type { IHarnessDriver } from "../types.js";

/** Cursor: editor only, so Install validates by parsing `~/.cursor/mcp.json`. */
export const CURSOR_DRIVER: IHarnessDriver = {
  hostId: HostId.Cursor,
  levels: INSTALL_LEVEL_ONLY,
};
