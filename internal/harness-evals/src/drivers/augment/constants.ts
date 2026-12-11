import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import type { IHarnessDriver } from "../types.js";

/** Augment (Auggie): no documented server-list command yet, so Install validates by parsing its config. */
export const AUGMENT_DRIVER: IHarnessDriver = {
  hostId: HostId.Augment,
};
