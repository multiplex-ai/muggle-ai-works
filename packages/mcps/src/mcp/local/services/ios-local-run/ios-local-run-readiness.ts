/** Checks that this Mac can run an iOS test, before anything is written or launched. */

import * as path from "node:path";

import { findBuiltApp } from "../../../../shared/ios-build/ios-app-inspector.js";
import { createIosToolchainSystem, IosMachineState } from "../../../../shared/ios-toolchain/index.js";
import { runTestPreflight, TestLocationEnum } from "../../../../shared/test-preflight/index.js";
import { readStudioCapabilitiesAsync, resolveStudioLaunchAsync } from "../studio-run-session.js";
import { StudioCapabilityEnum } from "../studio-run-session-types.js";
import {
  IOS_APP_NEXT_STEP,
  IOS_APP_PROBLEM_LABELS,
  IOS_SETUP_NEXT_STEP,
  STUDIO_MISSING_REFUSAL,
  STUDIO_TOO_OLD_REFUSAL,
} from "./ios-local-run-constants.js";
import type { IosLocalRunReadiness } from "./ios-local-run-types.js";

export async function checkIosLocalRunReadiness(params: { appPath: string; cwd: string }): Promise<IosLocalRunReadiness> {
  const system = createIosToolchainSystem();
  const preflight = await runTestPreflight(
    { repositoryRoot: params.cwd, changedFiles: [], namedTarget: "ios", locationChoice: TestLocationEnum.Here },
    system,
  );
  const machine = preflight.decisions[0]?.machine;
  if (machine?.state !== IosMachineState.Ready) {
    const nextStep = machine?.state === IosMachineState.NeedsSetup ? ` ${IOS_SETUP_NEXT_STEP}` : "";
    return { refusal: `${preflight.reason}${nextStep}` };
  }

  const studioLaunch = await resolveStudioLaunchAsync();
  const { electronAppPath } = studioLaunch;
  if (electronAppPath === null) {
    return { refusal: STUDIO_MISSING_REFUSAL };
  }
  const capabilities = await readStudioCapabilitiesAsync({
    executablePath: electronAppPath,
    platformName: system.platform,
  });
  if (!capabilities.includes(StudioCapabilityEnum.IosRun)) {
    return { refusal: STUDIO_TOO_OLD_REFUSAL };
  }

  const { problem } = await findBuiltApp(system, path.dirname(params.appPath), params.appPath);
  if (problem !== undefined) {
    return { refusal: `${params.appPath} ${IOS_APP_PROBLEM_LABELS[problem]}. ${IOS_APP_NEXT_STEP}` };
  }

  return {
    setup: {
      studioLaunch: { ...studioLaunch, electronAppPath: electronAppPath },
      toolPaths: { xcodePath: machine.xcode.appPath, driverDir: machine.paths.driverDirectory },
      templateSimulatorUdid: machine.templateSimulatorUdid,
    },
  };
}
