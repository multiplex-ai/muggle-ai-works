import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import type { IHarnessDriver } from "../types.js";

/** Windsurf: editor only, so Install validates by parsing its config. */
export const WINDSURF_DRIVER: IHarnessDriver = {
  hostId: HostId.Windsurf,
};
