import {
  getIosToolchainPaths,
  IOS_TOOLCHAIN_PINS,
  IosSetupMarkerStatus,
  readIosSetupMarkerStatus,
  writeIosSetupMarker,
  type IIosToolchainPins,
} from "../../../../../packages/mcps/src/shared/ios-toolchain/index.js";
import {
  IosLocalRunJobKindEnum,
  IosLocalRunStatusEnum,
  type IIosLocalRunProofJob,
  type IIosLocalRunProofResult,
} from "../../../../../packages/mcps/src/mcp/local/types/ios-local-run-types.js";
import { createFakeSystem, type IFakeMachine, type IFakeSystem } from "../../../../../packages/mcps/src/test/ios-toolchain-fake-system.js";
import type { IIosSetupCommandIo, IIosSetupDependencies } from "../../../../cli/ios-setup/ios-setup-types.js";
import type { ICommandRequest } from "../../../../cli/local-setup/local-setup-types.js";

const GB = 1024 ** 3;

export const FAKE_XCODE = { appPath: "/Applications/Xcode.app", version: "26.3" };
export const NO_DEVICES = '{"devices":{}}';
export const NO_RUNTIMES = '{"runtimes":[]}';
const CREATABLE_RUNTIMES = JSON.stringify({
  runtimes: [
    {
      identifier: "com.apple.CoreSimulator.SimRuntime.iOS-26-3",
      version: "26.3",
      isAvailable: true,
      supportedDeviceTypes: [{ name: "iPhone 17", identifier: "type.iPhone-17", productFamily: "iPhone" }],
    },
  ],
});

export interface IFakeSetupState {
  /** Changed in place as steps run, as the real machine would. */
  machine: IFakeMachine;
  freeDiskGb: number | undefined;
  isStudioInstalled: boolean;
  doesInstalledStudioRunIos: boolean;
  proofResult: Partial<IIosLocalRunProofResult> | undefined;
  runtimeDownloadExitCode: number;
}

export interface IFakeSetup {
  state: IFakeSetupState;
  system: IFakeSystem;
  dependencies: IIosSetupDependencies;
  /** Everything that changed the machine, in order. */
  changes: string[];
  installCommands: ICommandRequest[];
  proofJobs: IIosLocalRunProofJob[];
  /** Whether the setup looked finished while the proof ran. */
  wasMarkedDuringProof: boolean | undefined;
  markDriverInstalled: () => void;
  markComplete: () => void;
  /** Acts as a release that pins other files. */
  usePins: (pins: IIosToolchainPins) => void;
}

/** A Mac with Xcode ready and nothing of Muggle's installed, then the overrides. */
export function createFakeSetup(overrides: Partial<IFakeSetupState> = {}): IFakeSetup {
  const state: IFakeSetupState = {
    machine: { xcodes: [FAKE_XCODE], simctlOutput: NO_RUNTIMES, devicesOutput: NO_DEVICES },
    freeDiskGb: 200,
    isStudioInstalled: false,
    doesInstalledStudioRunIos: true,
    proofResult: { status: IosLocalRunStatusEnum.Passed },
    runtimeDownloadExitCode: 0,
    ...overrides,
  };
  const system = createFakeSystem(state.machine);
  const changes: string[] = [];
  const runSystemCommand = system.runCommand;
  const setup: IFakeSetup = {
    state: state,
    system: system,
    changes: changes,
    installCommands: [],
    proofJobs: [],
    wasMarkedDuringProof: undefined,
    markDriverInstalled: () => {
      const paths = getIosToolchainPaths(system.dataDirectory, setup.dependencies.pins);
      for (const executable of [paths.companionExecutable, paths.pythonExecutable, paths.clientExecutable]) {
        system.files.set(executable, "");
      }
    },
    markComplete: () => {
      setup.markDriverInstalled();
      state.machine.simctlOutput = undefined;
      state.machine.devicesOutput = undefined;
      state.isStudioInstalled = true;
      writeIosSetupMarker(system);
    },
    usePins: (pins) => {
      setup.dependencies.pins = pins;
    },
    dependencies: {
      system: {
        ...system,
        runCommand: async (request) => {
          const result = await runSystemCommand(request);
          if (request.args[0] === "create") {
            changes.push("template");
            state.machine.devicesOutput = undefined;
          }
          return result;
        },
      },
      pins: IOS_TOOLCHAIN_PINS,
      installDriver: async () => {
        changes.push("driver");
        setup.markDriverInstalled();
      },
      runCommand: async (request) => {
        setup.installCommands.push(request);
        changes.push("runtime");
        if (state.runtimeDownloadExitCode === 0) {
          state.machine.simctlOutput = CREATABLE_RUNTIMES;
        }
        return { exitCode: state.runtimeDownloadExitCode, stdout: "", stderr: "no network" };
      },
      readFreeDiskBytes: async () => (state.freeDiskGb === undefined ? undefined : state.freeDiskGb * GB),
      studio: {
        isInstalled: () => state.isStudioInstalled,
        canRunIos: async () => state.isStudioInstalled && state.doesInstalledStudioRunIos,
        install: async () => {
          changes.push("studio");
          state.isStudioInstalled = true;
        },
      },
      launchProof: async (job) => {
        changes.push("proof");
        setup.proofJobs.push(job);
        setup.wasMarkedDuringProof = isMarkedComplete(setup);
        return state.proofResult === undefined
          ? undefined
          : {
              kind: IosLocalRunJobKindEnum.Proof,
              runId: job.runId,
              status: IosLocalRunStatusEnum.Passed,
              evidence: "",
              startedAtMs: 1,
              finishedAtMs: 2,
              ...state.proofResult,
            };
      },
    },
  };
  return setup;
}

export function isMarkedComplete(setup: IFakeSetup): boolean {
  return readIosSetupMarkerStatus(setup.system, setup.dependencies.pins) === IosSetupMarkerStatus.Current;
}

export interface ICapturedIo extends IIosSetupCommandIo {
  lines: string[];
  errors: string[];
  questions: string[];
}

export function createCapturedIo(setup: IFakeSetup, answer = true, isInteractive = true): ICapturedIo {
  const lines: string[] = [];
  const errors: string[] = [];
  const questions: string[] = [];
  return {
    lines: lines,
    errors: errors,
    questions: questions,
    dependencies: setup.dependencies,
    isInteractive: isInteractive,
    confirm: async (question) => {
      questions.push(question);
      return answer;
    },
    print: (line) => lines.push(line),
    printError: (line) => errors.push(line),
  };
}
