import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import type { IHarnessDriver } from "../types.js";

/** xAI Grok Build: `grok mcp list` has no documented output format yet, so Install validates by parsing its TOML config. */
export const GROK_BUILD_DRIVER: IHarnessDriver = {
  hostId: HostId.GrokBuild,
};
