import path from "node:path";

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
import type { IDownloadEntry, IIosSetupCommandIo, IIosSetupDependencies } from "../../../../cli/ios-setup/ios-setup-types.js";
import type { ICommandRequest } from "../../../../cli/local-setup/local-setup-types.js";

const GB = 1024 ** 3;

export const FAKE_XCODE = { appPath: "/Applications/Xcode.app", version: "26.3" };
export const STAGING_DIRECTORY = "/staging";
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
  /** What the Downloads folder holds at each look, the last one from then on; undefined when it cannot be read. */
  downloads: (IDownloadEntry[] | undefined)[];
  /** The Xcode inside the download. */
  downloadedXcode: { version: string; minimumMacOs?: string };
  isSignedByApple: boolean;
  canWriteApplications: boolean;
  isPasswordGiven: boolean;
}

export interface IFakeSetup {
  state: IFakeSetupState;
  system: IFakeSystem;
  dependencies: IIosSetupDependencies;
  /** Everything that changed the machine, in order. */
  changes: string[];
  installCommands: ICommandRequest[];
  notices: string[];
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
    downloads: [[]],
    downloadedXcode: { version: "26.3" },
    isSignedByApple: true,
    canWriteApplications: true,
    isPasswordGiven: true,
    ...overrides,
  };
  const changes: string[] = [];
  const xcodes = (state.machine.xcodes ??= []);
  const system = createFakeSystem(state.machine);
  const addXcode = (appPath: string): void => {
    xcodes.push({ appPath: appPath, ...state.downloadedXcode });
    for (const program of ["simctl", "xcodebuild"]) {
      system.files.set(`${appPath}/Contents/Developer/usr/bin/${program}`, "");
    }
  };
  /** Acts as the programs the setup runs; returns the exit code. */
  const runProgram = ({ command, args }: ICommandRequest): number => {
    switch (path.posix.basename(command)) {
      case "open":
        changes.push("page");
        return 0;
      case "codesign":
        return state.isSignedByApple ? 0 : 3;
      case "sh":
        addXcode(`${args[3]}/Xcode.app`);
        return 0;
      case "mv":
        changes.push("xcode");
        addXcode(args[2]);
        return 0;
      case "osascript":
        if (!state.isPasswordGiven) {
          return 1;
        }
        changes.push("licence");
        state.machine.isLicenceAccepted = true;
        state.machine.isFirstLaunchDone = true;
        return 0;
      default:
        changes.push("runtime");
        if (state.runtimeDownloadExitCode === 0) {
          state.machine.simctlOutput = CREATABLE_RUNTIMES;
        }
        return state.runtimeDownloadExitCode;
    }
  };
  const runSystemCommand = system.runCommand;
  const setup: IFakeSetup = {
    state: state,
    system: system,
    changes: changes,
    installCommands: [],
    notices: [],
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
        return { exitCode: runProgram(request), stdout: "", stderr: "no network" };
      },
      notify: (line) => void setup.notices.push(line),
      xcodeFiles: {
        listFiles: (directory) =>
          directory === STAGING_DIRECTORY
            ? [{ name: "Xcode.app", sizeBytes: 1 }]
            : state.downloads.length > 1
              ? state.downloads.shift()
              : state.downloads[0],
        canWrite: () => state.canWriteApplications,
        createStagingDirectory: () => STAGING_DIRECTORY,
        removeDirectory: (directory) => void changes.push(`removed ${directory}`),
        wait: async () => undefined,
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
