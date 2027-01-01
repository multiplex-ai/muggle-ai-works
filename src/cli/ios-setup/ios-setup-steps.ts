/** The steps of `muggle ios-setup`. Each reads whether its result is in place, and brings it about when it is not. */

import { randomUUID } from "node:crypto";
import * as path from "node:path";

import {
  createTemplateSimulator,
  DEVELOPER_DIR_ENV_VAR,
  findTemplateSimulator,
  getIosToolchainPaths,
  IosMachineState,
  IosSetupRequirement,
  listIosRuntimes,
  writeIosSetupMarker,
  type IXcodeInstall,
} from "../../../packages/mcps/src/shared/ios-toolchain/index.js";
import { IosLocalRunJobKindEnum, IosLocalRunStatusEnum } from "../../../packages/mcps/src/mcp/local/types/ios-local-run-types.js";
import { describeCommandExit } from "../local-setup/local-setup-steps.js";

import {
  ADMINISTRATOR_PROMPT,
  ADMINISTRATOR_SCRIPT,
  DRIVER_DISK_BYTES,
  OSASCRIPT_EXECUTABLE,
  SIMULATOR_RUNTIME_ARGS,
  SIMULATOR_RUNTIME_SIZE,
  SIMULATOR_RUNTIME_TIMEOUT_MS,
  STUDIO_SIZE,
  STUDIO_UPGRADE_ACTION,
  UNSUPPORTED_MACHINE_EXPLANATIONS,
  XCODE_COMMAND_TIMEOUT_MS,
  XCODE_SIZE,
} from "./ios-setup-constants.js";
import { IosSetupStepId, IosSetupStepState, type IIosSetupContext, type IIosSetupStep, type IXcodeAgreementNeeds } from "./ios-setup-types.js";
import { buildXcodeAgreementsCommand, canMacOsRunXcode, describeXcodeInstall } from "./user-instructions.js";
import { installXcode, verifyAppleSignature } from "./xcode-install.js";

function isMissing(context: IIosSetupContext, requirement: IosSetupRequirement): boolean {
  return context.machine.state === IosMachineState.NeedsSetup && context.machine.missing.includes(requirement);
}

function requireXcode(context: IIosSetupContext): IXcodeInstall {
  if (!context.xcode) {
    throw new Error("No supported Xcode is installed.");
  }
  return context.xcode;
}

const machineStep: IIosSetupStep = {
  stepId: IosSetupStepId.Machine,
  inspect: async ({ machine }) =>
    machine.state === IosMachineState.CannotRun
      ? { state: IosSetupStepState.Blocked, action: UNSUPPORTED_MACHINE_EXPLANATIONS[machine.reason] }
      : { state: IosSetupStepState.InPlace, action: `Apple silicon on macOS ${machine.macOsVersion}.` },
};

const xcodeStep: IIosSetupStep = {
  stepId: IosSetupStepId.Xcode,
  inspect: async ({ machine, xcode }) => {
    if (machine.state !== IosMachineState.NeedsSetup || xcode) {
      return { state: IosSetupStepState.InPlace, action: `Xcode ${xcode?.version} at ${xcode?.appPath}.` };
    }
    return {
      state: canMacOsRunXcode(machine.macOsVersion) ? IosSetupStepState.ToRun : IosSetupStepState.WaitingOnYou,
      action: describeXcodeInstall(machine.xcodeSearch, machine.macOsVersion),
      size: XCODE_SIZE,
    };
  },
  run: async (context) => {
    if (context.machine.state !== IosMachineState.NeedsSetup) {
      throw new Error("This Mac needs no Xcode.");
    }
    return installXcode(context, context.machine.macOsVersion);
  },
};

function readAgreementNeeds(context: IIosSetupContext): IXcodeAgreementNeeds {
  return {
    licence: isMissing(context, IosSetupRequirement.XcodeLicence),
    firstLaunch: isMissing(context, IosSetupRequirement.XcodeFirstLaunch),
  };
}

const AGREEMENTS_IN_PLACE = "Accepted and installed.";

const xcodeAgreementsStep: IIosSetupStep = {
  stepId: IosSetupStepId.XcodeAgreements,
  inspect: async (context) => {
    const needs = readAgreementNeeds(context);
    if (!needs.licence && !needs.firstLaunch) {
      return { state: IosSetupStepState.InPlace, action: AGREEMENTS_IN_PLACE };
    }
    const parts = [...(needs.licence ? ["accept Apple's Xcode licence for you"] : []), ...(needs.firstLaunch ? ["install Xcode's components"] : [])];
    return {
      state: IosSetupStepState.ToRun,
      action: `Once you type your password in the window macOS shows, ${parts.join(" and ")}. Muggle never sees the password.`,
    };
  },
  run: async (context) => {
    const { dependencies } = context;
    const needs = readAgreementNeeds(context);
    if (!needs.licence && !needs.firstLaunch) {
      return AGREEMENTS_IN_PLACE;
    }
    const xcode = requireXcode(context);
    await verifyAppleSignature(dependencies, `${xcode.developerDirectory}/usr/bin/xcodebuild`);
    dependencies.notify("macOS is asking for your password in a window of its own.");
    const outcome = await dependencies.runCommand({
      command: OSASCRIPT_EXECUTABLE,
      args: [...ADMINISTRATOR_SCRIPT.flatMap((line) => ["-e", line]), buildXcodeAgreementsCommand(xcode, needs), ADMINISTRATOR_PROMPT],
      timeoutMs: XCODE_COMMAND_TIMEOUT_MS,
    });
    if (outcome.exitCode !== 0) {
      throw new Error(
        `It did not finish (${describeCommandExit(outcome)}). To do it yourself, run this in a terminal:\n\n    ${buildXcodeAgreementsCommand(xcode, needs, "sudo ")}\n`,
      );
    }
    return AGREEMENTS_IN_PLACE;
  },
};

const simulatorRuntimeStep: IIosSetupStep = {
  stepId: IosSetupStepId.SimulatorRuntime,
  inspect: async (context) =>
    isMissing(context, IosSetupRequirement.SimulatorRuntime)
      ? { state: IosSetupStepState.ToRun, action: "Download it from Apple through Xcode.", size: SIMULATOR_RUNTIME_SIZE }
      : { state: IosSetupStepState.InPlace, action: "Installed." },
  run: async (context) => {
    const xcode = requireXcode(context);
    if (!isMissing(context, IosSetupRequirement.SimulatorRuntime)) {
      return "Installed.";
    }
    const download = await context.dependencies.runCommand({
      command: `${xcode.developerDirectory}/usr/bin/xcodebuild`,
      args: SIMULATOR_RUNTIME_ARGS,
      env: { ...process.env, [DEVELOPER_DIR_ENV_VAR]: xcode.developerDirectory },
      timeoutMs: SIMULATOR_RUNTIME_TIMEOUT_MS,
      showsOutput: true,
    });
    if (download.exitCode !== 0) {
      throw new Error(`The iOS simulator download did not finish (${describeCommandExit(download)}).`);
    }
    const [runtime] = await listIosRuntimes(context.dependencies.system, xcode);
    if (!runtime) {
      throw new Error("The download finished, but Xcode lists no iOS simulator.");
    }
    return `iOS ${runtime.version} installed.`;
  },
};

const driverStep: IIosSetupStep = {
  stepId: IosSetupStepId.Driver,
  inspect: async (context) => {
    const { dataDirectory } = context.dependencies.system;
    const pins = context.dependencies.pins;
    const { rootDirectory } = getIosToolchainPaths(dataDirectory, pins);
    if (!isMissing(context, IosSetupRequirement.Driver)) {
      return { state: IosSetupStepState.InPlace, action: `Version ${pins.companion.version} in ${rootDirectory}.` };
    }
    const downloads = [pins.companion, pins.python, pins.client, ...pins.clientDependencies];
    return {
      state: IosSetupStepState.ToRun,
      action: `Install version ${pins.companion.version}, with its own Python, into ${rootDirectory}. Every file is checked against a pinned checksum.`,
      size: { downloadBytes: downloads.reduce((total, pin) => total + pin.sizeBytes, 0), diskBytes: DRIVER_DISK_BYTES },
    };
  },
  run: async ({ dependencies }) => {
    await dependencies.installDriver();
    return `Version ${dependencies.pins.companion.version} installed.`;
  },
};

const studioStep: IIosSetupStep = {
  stepId: IosSetupStepId.Studio,
  inspect: async ({ dependencies }) => {
    if (await dependencies.studio.canRunIos()) {
      return { state: IosSetupStepState.InPlace, action: "Installed, and runs iOS apps." };
    }
    return dependencies.studio.isInstalled()
      ? { state: IosSetupStepState.WaitingOnYou, action: STUDIO_UPGRADE_ACTION }
      : { state: IosSetupStepState.ToRun, action: "Install it.", size: STUDIO_SIZE };
  },
  run: async ({ dependencies }) => {
    await dependencies.studio.install();
    if (!(await dependencies.studio.canRunIos())) {
      throw new Error(STUDIO_UPGRADE_ACTION);
    }
    return "Installed.";
  },
};

const templateSimulatorStep: IIosSetupStep = {
  stepId: IosSetupStepId.TemplateSimulator,
  inspect: async (context) =>
    isMissing(context, IosSetupRequirement.TemplateSimulator)
      ? { state: IosSetupStepState.ToRun, action: "Create a simulator for Muggle alone; each run works on a copy of it." }
      : { state: IosSetupStepState.InPlace, action: "Created." },
  run: async (context) => {
    await createTemplateSimulator(context.dependencies.system, requireXcode(context));
    return "Created.";
  },
};

const proofStep: IIosSetupStep = {
  stepId: IosSetupStepId.Proof,
  inspect: async (context) =>
    isMissing(context, IosSetupRequirement.SetupProof)
      ? { state: IosSetupStepState.ToRun, action: "Have Studio start a simulator, take a screenshot, tap, and delete it." }
      : { state: IosSetupStepState.InPlace, action: "Passed." },
  run: async (context) => {
    const { system, pins, launchProof } = context.dependencies;
    const xcode = requireXcode(context);
    const templateSimulatorUdid = await findTemplateSimulator(system, xcode);
    if (templateSimulatorUdid === undefined) {
      throw new Error("Muggle's template simulator was not found.");
    }
    const runId = randomUUID();
    const result = await launchProof({
      kind: IosLocalRunJobKindEnum.Proof,
      runId: runId,
      resultFilePath: path.join(system.dataDirectory, "temp", `${runId}_ios_result.json`),
      toolPaths: { xcodePath: xcode.appPath, driverDir: getIosToolchainPaths(system.dataDirectory, pins).driverDirectory },
      templateSimulatorUdid: templateSimulatorUdid,
    });
    if (result?.runId !== runId || result.kind !== IosLocalRunJobKindEnum.Proof) {
      throw new Error("Studio ended with no usable result.");
    }
    if (result.status !== IosLocalRunStatusEnum.Passed) {
      const failedStep = result.failedStep ? ` at ${result.failedStep}` : "";
      throw new Error(`The check ended ${result.status}${failedStep}. ${result.evidence}`.trim());
    }
    writeIosSetupMarker(system, pins);
    return "A simulator started, was tapped, and was deleted.";
  },
};

export const IOS_SETUP_STEPS: readonly IIosSetupStep[] = [
  machineStep,
  xcodeStep,
  xcodeAgreementsStep,
  simulatorRuntimeStep,
  driverStep,
  studioStep,
  templateSimulatorStep,
  proofStep,
];
