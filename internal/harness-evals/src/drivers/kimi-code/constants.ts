import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import type { IHarnessDriver } from "../types.js";

/** Moonshot Kimi Code CLI: no documented server-list command yet, so Install validates by parsing its config. */
export const KIMI_CODE_DRIVER: IHarnessDriver = {
  hostId: HostId.KimiCode,
};
