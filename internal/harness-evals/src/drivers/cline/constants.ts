import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import { INSTALL_AND_USE_LEVELS } from "../../constants.js";
import type { IHarnessDriver } from "../types.js";

/** Cline: the extension and Cline CLI read the settings file Install parses; Use runs in Cline CLI. */
export const CLINE_DRIVER: IHarnessDriver = {
  hostId: HostId.Cline,
  levels: INSTALL_AND_USE_LEVELS,
};
