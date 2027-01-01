/** The iOS line of the status check. */

import {
  IosMachineState,
  IosSetupMarkerStatus,
  readIosMachineState,
  type IIosToolchainSystem,
} from "../../../packages/mcps/src/shared/ios-toolchain/index.js";

import { IOS_SETUP_COMMAND, UNSUPPORTED_MACHINE_EXPLANATIONS } from "./ios-setup-constants.js";
import type { IIosTestingStatus } from "./ios-setup-types.js";

export async function describeIosTesting(system?: IIosToolchainSystem): Promise<IIosTestingStatus> {
  const machine = await readIosMachineState(system);
  switch (machine.state) {
    case IosMachineState.Ready:
      return { isReady: true, description: `Ready on this Mac (Xcode ${machine.xcode.version})` };
    case IosMachineState.CannotRun:
      return { isReady: false, description: UNSUPPORTED_MACHINE_EXPLANATIONS[machine.reason] };
    case IosMachineState.NeedsSetup:
      return {
        isReady: false,
        description:
          machine.markerStatus === IosSetupMarkerStatus.Missing
            ? `Not set up on this Mac (optional). Run '${IOS_SETUP_COMMAND}' to set it up`
            : `Was set up, but something has changed since. Run '${IOS_SETUP_COMMAND}' to fix it`,
      };
  }
}
