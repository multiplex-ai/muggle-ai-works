import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import { EVERY_EVAL_LEVEL } from "../../constants.js";
import type { IHarnessDriver } from "../types.js";

/**
 * Kiro: the editor and Kiro CLI share `~/.kiro/settings/mcp.json`. `kiro-cli mcp list` refuses to run signed out,
 * and Install stays credential-free, so Install validates by parsing the config; Kiro CLI joins at Load and Use.
 */
export const KIRO_DRIVER: IHarnessDriver = {
  hostId: HostId.Kiro,
  levels: EVERY_EVAL_LEVEL,
};
