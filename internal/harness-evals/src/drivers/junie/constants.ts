import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import { INSTALL_AND_USE_LEVELS } from "../../constants.js";
import type { IHarnessDriver } from "../types.js";

/** JetBrains Junie: no documented server-list command yet, so Install validates by parsing its config. */
export const JUNIE_DRIVER: IHarnessDriver = {
  hostId: HostId.Junie,
  levels: INSTALL_AND_USE_LEVELS,
};
