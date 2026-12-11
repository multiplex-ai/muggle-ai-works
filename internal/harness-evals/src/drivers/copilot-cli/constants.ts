import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import type { IHarnessDriver } from "../types.js";

/** GitHub Copilot CLI: no documented server-list command yet, so Install validates by parsing its config. */
export const COPILOT_CLI_DRIVER: IHarnessDriver = {
  hostId: HostId.CopilotCli,
};
