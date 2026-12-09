import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import { INSTALL_LEVEL_ONLY } from "../../constants.js";
import type { IHarnessDriver } from "../types.js";

/** GitHub Copilot in VS Code: editor only, so Install validates by parsing its config. */
export const VSCODE_DRIVER: IHarnessDriver = {
  hostId: HostId.VsCode,
  levels: INSTALL_LEVEL_ONLY,
};
