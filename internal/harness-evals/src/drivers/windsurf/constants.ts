import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import { INSTALL_LEVEL_ONLY } from "../../constants.js";
import type { IHarnessDriver } from "../types.js";

/** Windsurf: editor only, so Install validates by parsing its config. */
export const WINDSURF_DRIVER: IHarnessDriver = {
  hostId: HostId.Windsurf,
  levels: INSTALL_LEVEL_ONLY,
};
