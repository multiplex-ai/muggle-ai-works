import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import type { IHarnessDriver } from "../types.js";

/** Cursor: editor only, so Install validates by parsing `~/.cursor/mcp.json`. */
export const CURSOR_DRIVER: IHarnessDriver = {
  hostId: HostId.Cursor,
};
