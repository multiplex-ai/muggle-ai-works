import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import { INSTALL_AND_USE_LEVELS } from "../../constants.js";
import type { IHarnessDriver } from "../types.js";

/** GitHub Copilot CLI: no documented server-list command yet, so Install validates by parsing its config. */
export const COPILOT_CLI_DRIVER: IHarnessDriver = {
  hostId: HostId.CopilotCli,
  levels: INSTALL_AND_USE_LEVELS,
};
