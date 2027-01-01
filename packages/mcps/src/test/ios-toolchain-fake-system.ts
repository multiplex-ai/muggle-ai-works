import path from "node:path";

import { IOS_TEMPLATE_SIMULATOR_NAME, type IIosToolchainCommand, type IIosToolchainSystem } from "../shared/ios-toolchain/index.js";

/** An Xcode app on the fake Mac. Omitting `version` leaves its Info.plist unreadable. */
export interface IFakeXcode {
  appPath: string;
  version?: string;
  minimumMacOs?: string;
  lacksSimctl?: boolean;
  bundleIdentifier?: string;
}

export interface IFakeMachine {
  platform?: NodeJS.Platform;
  architecture?: string;
  /** What `sysctl hw.optional.arm64` prints; absent makes the command fail, as on Intel. */
  arm64Sysctl?: string;
  /** Null makes `sw_vers` fail. */
  macOsVersion?: string | null;
  xcodes?: IFakeXcode[];
  selectedDirectory?: string;
  isLicenceAccepted?: boolean;
  isFirstLaunchDone?: boolean;
  /** What `simctl list runtimes` prints. */
  simctlOutput?: string;
  /** What `simctl list devices` prints; by default Muggle's template exists. */
  devicesOutput?: string;
}

export interface IFakeSystem extends IIosToolchainSystem {
  files: Map<string, string>;
  commands: IIosToolchainCommand[];
}

export const FAKE_HOME = "/Users/dev";

const IOS_RUNTIME_LIST = JSON.stringify({
  runtimes: [{ identifier: "com.apple.CoreSimulator.SimRuntime.iOS-26-3", isAvailable: true }],
});

const TEMPLATE_DEVICE_LIST = JSON.stringify({
  devices: {
    "com.apple.CoreSimulator.SimRuntime.iOS-26-3": [{ name: IOS_TEMPLATE_SIMULATOR_NAME, udid: "TEMPLATE-UDID", isAvailable: true }],
  },
});

/** A Mac with working defaults and no Xcode; commands it does not know fail. */
export function createFakeSystem(machine: IFakeMachine = {}): IFakeSystem {
  const xcodes = machine.xcodes ?? [];
  const files = new Map<string, string>();
  const commands: IIosToolchainCommand[] = [];
  const succeed = (stdout: string) => ({ exitCode: 0, stdout: stdout });
  const fail = { exitCode: 1, stdout: "" };

  for (const xcode of xcodes) {
    if (!xcode.lacksSimctl) {
      files.set(`${xcode.appPath}/Contents/Developer/usr/bin/simctl`, "");
      files.set(`${xcode.appPath}/Contents/Developer/usr/bin/xcodebuild`, "");
    }
  }

  const answer = ({ command, args, env }: IIosToolchainCommand) => {
    switch (path.posix.basename(command)) {
      case "sw_vers":
        return machine.macOsVersion === null ? fail : succeed(`${machine.macOsVersion ?? "15.6"}\n`);
      case "sysctl":
        return machine.arm64Sysctl === undefined ? fail : succeed(`${machine.arm64Sysctl}\n`);
      case "xcode-select":
        return machine.selectedDirectory === undefined ? fail : succeed(`${machine.selectedDirectory}\n`);
      case "plutil": {
        const xcode = xcodes.find((candidate) => args.includes(`${candidate.appPath}/Contents/Info.plist`));
        const values: Record<string, string | undefined> = {
          CFBundleIdentifier: xcode?.bundleIdentifier ?? "com.apple.dt.Xcode",
          CFBundleShortVersionString: xcode?.version,
          LSMinimumSystemVersion: xcode?.minimumMacOs ?? "15.6",
        };
        const value = xcode?.version === undefined ? undefined : values[args[1]];
        return value === undefined ? fail : succeed(`${value}\n`);
      }
      case "xcodebuild":
        if (!env?.DEVELOPER_DIR) {
          return fail;
        }
        return (args[0] === "-license" ? machine.isLicenceAccepted : machine.isFirstLaunchDone) === false ? fail : succeed("");
      case "simctl":
        if (!env?.DEVELOPER_DIR) {
          return fail;
        }
        if (args[0] === "create") {
          return succeed("CREATED-UDID\n");
        }
        return succeed(args[1] === "devices" ? (machine.devicesOutput ?? TEMPLATE_DEVICE_LIST) : (machine.simctlOutput ?? IOS_RUNTIME_LIST));
      default:
        return fail;
    }
  };

  return {
    platform: machine.platform ?? "darwin",
    architecture: machine.architecture ?? "arm64",
    homeDirectory: FAKE_HOME,
    dataDirectory: path.join(FAKE_HOME, ".muggle-ai"),
    files: files,
    commands: commands,
    runCommand: async (request) => {
      commands.push(request);
      return answer(request);
    },
    pathExists: (absolutePath) => files.has(absolutePath),
    listDirectory: (directory) =>
      xcodes.filter((xcode) => path.posix.dirname(xcode.appPath) === directory).map((xcode) => path.posix.basename(xcode.appPath)),
    readTextFile: (filePath) => files.get(filePath) ?? null,
    writeTextFile: (filePath, contents) => {
      files.set(filePath, contents);
    },
    removeFile: (filePath) => {
      files.delete(filePath);
    },
  };
}
