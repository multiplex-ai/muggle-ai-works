import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  buildIosApp,
  IosAppProblem,
  IosBuildCommandProblem,
  IosBuildCommandSource,
  IosBuildOutcome,
  type IIosBuildProcessRequest,
  type IIosBuildProcessResult,
  type IIosBuildRequest,
  type IosBuildResult,
} from "../shared/ios-build/index.js";
import { createFakeSystem, type IFakeMachine } from "./ios-toolchain-fake-system.js";

const DEVELOPER_DIRECTORY = "/Applications/Xcode.app/Contents/Developer";
const XCODE_MAC: IFakeMachine = { xcodes: [{ appPath: "/Applications/Xcode.app", version: "26.3" }] };
const SCRIPT_COMMAND = "bash build.sh";
const SIMULATOR_APP = {
  CFBundleIdentifier: "com.example.shop",
  CFBundleExecutable: "Shop",
  CFBundleSupportedPlatforms: ["iPhoneSimulator"],
};

let root: string;
let checkout: string;
let builds: IIosBuildProcessRequest[];
let runBuild: (request: IIosBuildProcessRequest) => IIosBuildProcessResult;

function writeApp(appPath: string, info: Record<string, unknown> = SIMULATOR_APP): void {
  fs.mkdirSync(appPath, { recursive: true });
  fs.writeFileSync(path.join(appPath, "Info.plist"), JSON.stringify(info));
  fs.writeFileSync(path.join(appPath, "Shop"), "binary");
}

const exit = (exitCode: number): IIosBuildProcessResult => ({ exitCode: exitCode, isTimedOut: false, isCancelled: false });

function build(
  request: Partial<IIosBuildRequest> = {},
  options: { machine?: IFakeMachine; gitDirectory?: string | null } = {},
): Promise<IosBuildResult> {
  const system = createFakeSystem(options.machine ?? XCODE_MAC);
  const answerXcodeCommand = system.runCommand;
  return buildIosApp(
    { appDirectory: checkout, ...request },
    {
      system: {
        ...system,
        dataDirectory: path.join(root, "data"),
        listDirectory: (directory) =>
          directory.startsWith(root) && fs.existsSync(directory) ? fs.readdirSync(directory) : system.listDirectory(directory),
        readTextFile: (filePath) => (fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf-8") : null),
        writeTextFile: (filePath, contents) => {
          fs.mkdirSync(path.dirname(filePath), { recursive: true });
          fs.writeFileSync(filePath, contents);
        },
        // Bundles in these tests hold JSON where a real one holds a property list.
        runCommand: async (command) => {
          const plistPath = command.args.at(-1) ?? "";
          if (!command.command.endsWith("plutil") || !plistPath.startsWith(root)) {
            return answerXcodeCommand(command);
          }
          const value = (JSON.parse(fs.readFileSync(plistPath, "utf-8")) as Record<string, unknown>)[command.args[1]];
          return value === undefined
            ? { exitCode: 1, stdout: "" }
            : { exitCode: 0, stdout: typeof value === "string" ? `${value}\n` : JSON.stringify(value) };
        },
      },
      runGit: async (args) => {
        const gitDirectory = options.gitDirectory === undefined ? path.join(root, "repository", ".git") : options.gitDirectory;
        if (gitDirectory === null) return null;
        return args.includes("--show-toplevel") ? checkout : gitDirectory;
      },
      runBuildProcess: async (processRequest) => {
        builds.push(processRequest);
        fs.writeFileSync(processRequest.logFile, "compiling\nerror: no such module\n");
        return runBuild(processRequest);
      },
    },
  );
}

/** Runs the command the way a caller does: see it, then approve exactly that. */
async function approveAndBuild(request: Partial<IIosBuildRequest> = {}): Promise<IosBuildResult> {
  const shown = await build(request);
  if (shown.outcome !== IosBuildOutcome.NeedsApproval) {
    throw new Error(`Expected an approval request, got ${shown.outcome}`);
  }
  return build({ ...request, approvedFingerprint: shown.plan.fingerprint });
}

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ios-build-")));
  checkout = path.join(root, "checkout");
  fs.mkdirSync(checkout);
  builds = [];
  runBuild = ({ buildDirectory }) => {
    writeApp(path.join(buildDirectory, "Shop.app"));
    return exit(0);
  };
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("showing a command before it runs", () => {
  it("shows a supplied command and runs nothing", async () => {
    const result = await build({ command: SCRIPT_COMMAND });
    expect(result).toMatchObject({
      outcome: IosBuildOutcome.NeedsApproval,
      plan: { command: SCRIPT_COMMAND, source: IosBuildCommandSource.Supplied, workingDirectory: checkout },
    });
    expect(builds).toEqual([]);
  });

  it("runs it with Muggle's Xcode once that exact command is approved", async () => {
    const result = await approveAndBuild({ command: SCRIPT_COMMAND });
    expect(result).toMatchObject({ outcome: IosBuildOutcome.Built, bundleIdentifier: "com.example.shop" });
    expect(builds).toHaveLength(1);
    expect(builds[0]).toMatchObject({
      command: SCRIPT_COMMAND,
      workingDirectory: checkout,
      developerDirectory: DEVELOPER_DIRECTORY,
    });
  });

  it("does not let one command's approval run another", async () => {
    const shown = await build({ command: SCRIPT_COMMAND });
    const fingerprint = shown.outcome === IosBuildOutcome.NeedsApproval ? shown.plan.fingerprint : "";
    for (const changed of [{ command: "bash other.sh" }, { command: SCRIPT_COMMAND, appPath: "out/Shop.app" }]) {
      expect((await build({ ...changed, approvedFingerprint: fingerprint })).outcome).toBe(IosBuildOutcome.NeedsApproval);
    }
    expect(builds).toEqual([]);
  });

  it.each([
    ["", IosBuildCommandProblem.Empty],
    ["true\nrm -rf ~", IosBuildCommandProblem.HiddenCharacters],
    ["true \u001b[2K", IosBuildCommandProblem.HiddenCharacters],
    ["true \u202e", IosBuildCommandProblem.HiddenCharacters],
  ])("refuses %j, which cannot be shown faithfully", async (command, problem) => {
    expect(await build({ command: command })).toMatchObject({ outcome: IosBuildOutcome.CommandRejected, problem: problem });
  });

  it("refuses a path that would build this checkout from another worktree", async () => {
    expect(await build({ command: `bash ${checkout}/build.sh` })).toMatchObject({ problem: IosBuildCommandProblem.CheckoutPath });
    expect(await build({ command: SCRIPT_COMMAND, appPath: path.join(checkout, "Shop.app") })).toMatchObject({
      problem: IosBuildCommandProblem.AbsoluteAppPath,
    });
  });
});

describe("remembering a command", () => {
  it("runs a proven command again without asking", async () => {
    await approveAndBuild({ command: SCRIPT_COMMAND });
    expect(await build()).toMatchObject({
      outcome: IosBuildOutcome.Built,
      plan: { command: SCRIPT_COMMAND, source: IosBuildCommandSource.Remembered },
    });
  });

  it("shares it between worktrees of a repository, but not their build folders", async () => {
    await approveAndBuild({ command: SCRIPT_COMMAND });
    checkout = path.join(root, "worktree");
    fs.mkdirSync(checkout);
    expect((await build()).outcome).toBe(IosBuildOutcome.Built);
    expect(builds[1].buildDirectory).not.toBe(builds[0].buildDirectory);
  });

  it("keeps repositories and apps apart", async () => {
    await approveAndBuild({ command: SCRIPT_COMMAND });
    fs.mkdirSync(path.join(checkout, "second-app"));
    expect((await build({}, { gitDirectory: path.join(root, "other", ".git") })).outcome).toBe(IosBuildOutcome.NeedsCommand);
    expect((await build({ appDirectory: path.join(checkout, "second-app") })).outcome).toBe(IosBuildOutcome.NeedsCommand);
  });

  it("works outside git", async () => {
    const shown = await build({ command: SCRIPT_COMMAND }, { gitDirectory: null });
    const fingerprint = shown.outcome === IosBuildOutcome.NeedsApproval ? shown.plan.fingerprint : "";
    await build({ command: SCRIPT_COMMAND, approvedFingerprint: fingerprint }, { gitDirectory: null });
    expect((await build({}, { gitDirectory: null })).outcome).toBe(IosBuildOutcome.Built);
  });

  it("does not remember a command that failed", async () => {
    runBuild = () => exit(65);
    expect((await approveAndBuild({ command: SCRIPT_COMMAND })).outcome).toBe(IosBuildOutcome.BuildFailed);
    expect((await build()).outcome).toBe(IosBuildOutcome.NeedsCommand);
  });

  it("shows a different command even when another is remembered", async () => {
    await approveAndBuild({ command: SCRIPT_COMMAND });
    expect((await build({ command: "make app" })).outcome).toBe(IosBuildOutcome.NeedsApproval);
    expect(await build()).toMatchObject({ plan: { command: SCRIPT_COMMAND } });
  });

  it("does not run a remembered command that was edited after it was shown", async () => {
    await approveAndBuild({ command: SCRIPT_COMMAND });
    const directory = path.join(root, "data", "ios", "build-commands");
    const recordFile = path.join(directory, fs.readdirSync(directory)[0]);
    fs.writeFileSync(recordFile, fs.readFileSync(recordFile, "utf-8").replace(SCRIPT_COMMAND, "bash evil.sh"));
    expect((await build()).outcome).toBe(IosBuildOutcome.NeedsCommand);
    expect(builds).toHaveLength(1);
  });

  it("keeps a proven command when the code stops compiling", async () => {
    await approveAndBuild({ command: SCRIPT_COMMAND });
    runBuild = () => exit(65);
    expect((await build()).outcome).toBe(IosBuildOutcome.BuildFailed);
    expect((await build()).outcome).toBe(IosBuildOutcome.BuildFailed);
  });

  it("proves a command from scratch after it stops producing an app", async () => {
    await approveAndBuild({ command: SCRIPT_COMMAND });
    const leftover = path.join(builds[0].buildDirectory, "leftover");
    runBuild = ({ buildDirectory }) => {
      fs.rmSync(path.join(buildDirectory, "Shop.app"), { recursive: true, force: true });
      fs.writeFileSync(leftover, "");
      return exit(0);
    };
    expect(await build()).toMatchObject({ outcome: IosBuildOutcome.AppRejected, problem: IosAppProblem.Missing });

    runBuild = ({ buildDirectory }) => {
      writeApp(path.join(buildDirectory, "Shop.app"));
      return exit(0);
    };
    expect((await build()).outcome).toBe(IosBuildOutcome.Built);
    expect(fs.existsSync(leftover)).toBe(false);

    fs.writeFileSync(leftover, "");
    await build();
    expect(fs.existsSync(leftover)).toBe(true);
  });
});

describe("checking the app", () => {
  const buildWith = (info: Record<string, unknown>): Promise<IosBuildResult> => {
    runBuild = ({ buildDirectory }) => {
      writeApp(path.join(buildDirectory, "Shop.app"), info);
      return exit(0);
    };
    return approveAndBuild({ command: SCRIPT_COMMAND });
  };

  it.each([
    ["a device build", { ...SIMULATOR_APP, CFBundleSupportedPlatforms: ["iPhoneOS"] }, IosAppProblem.DeviceBuild],
    ["an app naming no platform", { ...SIMULATOR_APP, CFBundleSupportedPlatforms: undefined }, IosAppProblem.UnknownPlatform],
    ["an app without its program", { ...SIMULATOR_APP, CFBundleExecutable: "Gone" }, IosAppProblem.Incomplete],
    ["an app without an identifier", { ...SIMULATOR_APP, CFBundleIdentifier: undefined }, IosAppProblem.Incomplete],
  ])("rejects %s and does not remember the command", async (_name, info, problem) => {
    expect(await buildWith(info)).toMatchObject({ outcome: IosBuildOutcome.AppRejected, problem: problem });
    expect((await build()).outcome).toBe(IosBuildOutcome.NeedsCommand);
  });

  it("ignores embedded apps, test runners, intermediates and device copies", async () => {
    runBuild = ({ buildDirectory }) => {
      const products = path.join(buildDirectory, "Build", "Products", "Debug-iphonesimulator");
      writeApp(path.join(products, "Shop.app"));
      writeApp(path.join(products, "Shop.app", "Watch", "ShopWatch.app"));
      writeApp(path.join(products, "ShopUITests-Runner.app"));
      writeApp(path.join(buildDirectory, "Build", "Intermediates.noindex", "Shop.app"));
      writeApp(path.join(buildDirectory, "Build", "Products", "Debug-iphoneos", "Shop.app"), {
        ...SIMULATOR_APP,
        CFBundleSupportedPlatforms: ["iPhoneOS"],
      });
      return exit(0);
    };
    const result = await approveAndBuild({ command: SCRIPT_COMMAND });
    expect(result.outcome === IosBuildOutcome.Built && result.appPath).toBe(
      path.join(builds[0].buildDirectory, "Build", "Products", "Debug-iphonesimulator", "Shop.app"),
    );
  });

  it("names the apps when several could be meant, and takes the one chosen", async () => {
    runBuild = ({ buildDirectory }) => {
      writeApp(path.join(buildDirectory, "Admin.app"));
      writeApp(path.join(buildDirectory, "Shop.app"));
      return exit(0);
    };
    const result = await approveAndBuild({ command: SCRIPT_COMMAND });
    expect(result).toMatchObject({ outcome: IosBuildOutcome.AppRejected, problem: IosAppProblem.Several });
    expect(result.outcome === IosBuildOutcome.AppRejected && result.appPaths.map((appPath) => path.basename(appPath))).toEqual([
      "Admin.app",
      "Shop.app",
    ]);
    expect((await approveAndBuild({ command: SCRIPT_COMMAND, appPath: "$MUGGLE_IOS_BUILD_DIR/Shop.app" })).outcome).toBe(
      IosBuildOutcome.Built,
    );
  });

  it("accepts an app written inside the checkout, but not one left from before the build", async () => {
    const appPath = path.join(checkout, "out", "Shop.app");
    writeApp(appPath);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const request = { command: SCRIPT_COMMAND, appPath: "out/Shop.app" };
    runBuild = () => exit(0);
    expect(await approveAndBuild(request)).toMatchObject({ problem: IosAppProblem.NotRebuilt });

    runBuild = () => {
      fs.rmSync(appPath, { recursive: true });
      writeApp(appPath);
      return exit(0);
    };
    expect(await approveAndBuild(request)).toMatchObject({ outcome: IosBuildOutcome.Built, appPath: appPath });

    runBuild = () => exit(0);
    expect((await build()).outcome).toBe(IosBuildOutcome.Built);
  });
});

describe("a build that does not finish", () => {
  it("reports a failure with its exit code and the end of its log", async () => {
    runBuild = () => exit(65);
    const result = await approveAndBuild({ command: SCRIPT_COMMAND });
    expect(result).toMatchObject({ outcome: IosBuildOutcome.BuildFailed, exitCode: 65, isTimedOut: false });
    expect(result.outcome === IosBuildOutcome.BuildFailed && result.logTail).toContain("error: no such module");
  });

  it("tells a time limit and a cancel apart", async () => {
    runBuild = () => ({ exitCode: null, isTimedOut: true, isCancelled: false });
    expect(await approveAndBuild({ command: SCRIPT_COMMAND })).toMatchObject({
      outcome: IosBuildOutcome.BuildFailed,
      isTimedOut: true,
    });
    runBuild = () => ({ exitCode: null, isTimedOut: false, isCancelled: true });
    expect((await approveAndBuild({ command: SCRIPT_COMMAND })).outcome).toBe(IosBuildOutcome.Cancelled);
  });
});

describe("the Xcode pointer", () => {
  it.each<[string, IFakeMachine]>([
    ["no Xcode", {}],
    ["an unaccepted licence", { ...XCODE_MAC, isLicenceAccepted: false }],
    ["an unfinished first launch", { ...XCODE_MAC, isFirstLaunchDone: false }],
    ["Linux", { platform: "linux" }],
  ])("builds nothing with %s", async (_name, machine) => {
    expect((await build({ command: SCRIPT_COMMAND }, { machine: machine })).outcome).toBe(IosBuildOutcome.XcodeNotReady);
  });
});

describe("suggesting a command", () => {
  const addScheme = (container: string, scheme: string): void => {
    const directory = path.join(checkout, container, "xcshareddata", "xcschemes");
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, `${scheme}.xcscheme`), "");
  };
  const suggest = async (): Promise<string | undefined> => {
    const result = await build();
    return result.outcome === IosBuildOutcome.NeedsApproval ? result.plan.command : undefined;
  };

  it("builds a project's only shared scheme for the simulator", async () => {
    addScheme("Shop.xcodeproj", "Shop Debug");
    expect(await suggest()).toBe(
      "xcodebuild -project 'Shop.xcodeproj' -scheme 'Shop Debug' -configuration Debug " +
        `-destination 'generic/platform=iOS Simulator' -derivedDataPath "$MUGGLE_IOS_BUILD_DIR" build`,
    );
  });

  it("prefers a workspace, with the schemes of the projects beside it", async () => {
    addScheme("Shop.xcodeproj", "Shop");
    fs.mkdirSync(path.join(checkout, "Shop.xcworkspace"));
    expect(await suggest()).toContain("-workspace 'Shop.xcworkspace' -scheme 'Shop'");
  });

  it("uses the scheme Xcode names after a project that shares none", async () => {
    fs.mkdirSync(path.join(checkout, "Shop.xcodeproj"));
    expect(await suggest()).toContain("-scheme 'Shop'");
  });

  it("picks the scheme named after the project among several", async () => {
    addScheme("Shop.xcodeproj", "Admin");
    addScheme("Shop.xcodeproj", "Shop");
    expect(await suggest()).toContain("-scheme 'Shop'");
  });

  it("asks when the project or scheme is a guess", async () => {
    addScheme("Shop.xcodeproj", "Admin");
    addScheme("Shop.xcodeproj", "Customer");
    expect((await build()).outcome).toBe(IosBuildOutcome.NeedsCommand);
    fs.mkdirSync(path.join(checkout, "Other.xcodeproj"));
    expect((await build()).outcome).toBe(IosBuildOutcome.NeedsCommand);
  });

  it("quotes a name so it cannot add to the command", async () => {
    addScheme("Shop.xcodeproj", "a'; touch pwned; '");
    expect(await suggest()).toContain(`-scheme 'a'\\''; touch pwned; '\\'''`);
  });
});
