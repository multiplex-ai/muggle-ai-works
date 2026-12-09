import { HostId } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import { INSTALL_AND_USE_LEVELS } from "../../constants.js";
import type { IHarnessDriver } from "../types.js";

/** Mistral Vibe: no documented server-list command yet, so Install validates by parsing its TOML config. */
export const MISTRAL_VIBE_DRIVER: IHarnessDriver = {
  hostId: HostId.MistralVibe,
  levels: INSTALL_AND_USE_LEVELS,
};
