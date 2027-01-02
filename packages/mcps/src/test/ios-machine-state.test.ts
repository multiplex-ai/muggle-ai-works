import { describe, expect, it } from "vitest";

import {
  getIosToolchainPaths,
  IOS_TOOLCHAIN_PINS,
  IosMachineState,
  IosSetupMarkerStatus,
  IosSetupRequirement,
  IosUnsupportedReason,
  readIosMachineState,
  writeIosSetupMarker,
} from "../shared/ios-toolchain/index.js";
import { createFakeSystem, type IFakeMachine, type IFakeSystem } from "./ios-toolchain-fake-system.js";

const XCODE = { appPath: "/Applications/Xcode.app", version: "26.3" };
const EVERY_REQUIREMENT = Object.values(IosSetupRequirement);

function installDriver(system: IFakeSystem): void {
  const paths = getIosToolchainPaths(system.dataDirectory);
  for (const executable of [paths.companionExecutable, paths.pythonExecutable, paths.clientExecutable]) {
    system.files.set(executable, "");
  }
}

function createPreparedSystem(machine: IFakeMachine = {}): IFakeSystem {
  const system = createFakeSystem({ xcodes: [XCODE], ...machine });
  installDriver(system);
  writeIosSetupMarker(system);
  return system;
}

describe("readIosMachineState", () => {
  it.each<[string, IFakeMachine, IosUnsupportedReason]>([
    ["Windows", { platform: "win32", architecture: "x64" }, IosUnsupportedReason.NotMac],
    ["Linux on arm64", { platform: "linux" }, IosUnsupportedReason.NotMac],
    ["an Intel Mac", { architecture: "x64" }, IosUnsupportedReason.IntelMac],
    ["macOS 14", { macOsVersion: "14.7.1" }, IosUnsupportedReason.MacOsTooOld],
    ["an unreadable macOS version", { macOsVersion: null }, IosUnsupportedReason.MacOsVersionUnknown],
  ])("cannot run on %s", async (_label, machine, reason) => {
    expect(await readIosMachineState(createFakeSystem(machine))).toMatchObject({ state: IosMachineState.CannotRun, reason: reason });
  });

  it("runs no command off a Mac", async () => {
    const system = createFakeSystem({ platform: "linux" });
    await readIosMachineState(system);
    expect(system.commands).toEqual([]);
  });

  it.each(["15.0", "15.6", "26.1"])("can be set up on macOS %s", async (macOsVersion) => {
    expect((await readIosMachineState(createFakeSystem({ macOsVersion: macOsVersion }))).state).toBe(IosMachineState.NeedsSetup);
  });

  it("recognises Apple silicon from an Intel build of Node", async () => {
    const report = await readIosMachineState(createFakeSystem({ architecture: "x64", arm64Sysctl: "1" }));
    expect(report.state).toBe(IosMachineState.NeedsSetup);
  });

  it("lists everything on a Mac with Command Line Tools only", async () => {
    const report = await readIosMachineState(createFakeSystem({ selectedDirectory: "/Library/Developer/CommandLineTools" }));
    expect(report).toEqual({
      state: IosMachineState.NeedsSetup,
      macOsVersion: "15.6",
      missing: EVERY_REQUIREMENT,
      xcodeSearch: { rejected: [], isCommandLineToolsSelected: true },
      markerStatus: IosSetupMarkerStatus.Missing,
    });
  });

  it("is ready once everything is in place, without writing anything", async () => {
    const system = createPreparedSystem();
    const filesBefore = new Map(system.files);
    expect(await readIosMachineState(system)).toMatchObject({
      state: IosMachineState.Ready,
      xcode: { version: "26.3" },
      templateSimulatorUdid: "TEMPLATE-UDID",
      paths: getIosToolchainPaths(system.dataDirectory),
    });
    expect(system.files).toEqual(filesBefore);
  });

  it.each<[IosSetupRequirement, IFakeMachine]>([
    [IosSetupRequirement.XcodeLicence, { isLicenceAccepted: false }],
    [IosSetupRequirement.XcodeFirstLaunch, { isFirstLaunchDone: false }],
    [IosSetupRequirement.SimulatorRuntime, { simctlOutput: '{"runtimes":[]}' }],
    [
      IosSetupRequirement.SimulatorRuntime,
      { simctlOutput: '{"runtimes":[{"identifier":"com.apple.CoreSimulator.SimRuntime.iOS-26-3","isAvailable":false}]}' },
    ],
    [
      IosSetupRequirement.SimulatorRuntime,
      { simctlOutput: '{"runtimes":[{"identifier":"com.apple.CoreSimulator.SimRuntime.watchOS-26-0","isAvailable":true}]}' },
    ],
    [IosSetupRequirement.SimulatorRuntime, { simctlOutput: "not json" }],
    [IosSetupRequirement.TemplateSimulator, { devicesOutput: '{"devices":{}}' }],
    [IosSetupRequirement.TemplateSimulator, { devicesOutput: "not json" }],
  ])("names %s as the only thing missing for %j", async (requirement, machine) => {
    expect(await readIosMachineState(createPreparedSystem(machine))).toMatchObject({
      state: IosMachineState.NeedsSetup,
      missing: [requirement],
    });
  });

  it.each(["companionExecutable", "pythonExecutable", "clientExecutable"] as const)(
    "needs the driver again when its %s is gone, even with a current marker",
    async (executable) => {
      const system = createPreparedSystem();
      system.files.delete(getIosToolchainPaths(system.dataDirectory)[executable]);
      expect(await readIosMachineState(system)).toMatchObject({
        missing: [IosSetupRequirement.Driver],
        markerStatus: IosSetupMarkerStatus.Current,
      });
    },
  );

  it("needs the driver and proof again once a pin changes", async () => {
    const pins = { ...IOS_TOOLCHAIN_PINS, companion: { ...IOS_TOOLCHAIN_PINS.companion, version: "1.8.1" } };
    expect(await readIosMachineState(createPreparedSystem(), pins)).toMatchObject({
      missing: [IosSetupRequirement.Driver, IosSetupRequirement.SetupProof],
      markerStatus: IosSetupMarkerStatus.Stale,
    });
  });
});
