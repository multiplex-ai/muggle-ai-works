/** Tests for deciding where each target of a test runs. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AppTargetEnum } from "../shared/app-target/index.js";
import { getIosToolchainPaths, IosMachineState, writeIosSetupMarker } from "../shared/ios-toolchain/index.js";
import {
  runTestPreflight,
  TestLocationEnum,
  TestPreflightActionEnum,
  TestPreflightOutcomeEnum,
  type ITestPreflightRequest,
} from "../shared/test-preflight/index.js";
import { createFakeSystem, type IFakeMachine, type IFakeSystem } from "./ios-toolchain-fake-system.js";

const { AskUser, OfferSetup, Refuse, RunHere, RunOnInfrastructure, Stop, UseWebRules } = TestPreflightActionEnum;
const { Here, Infrastructure } = TestLocationEnum;

const XCODES = [{ appPath: "/Applications/Xcode.app", version: "26.1" }];

const WINDOWS: IFakeMachine = { platform: "win32", architecture: "x64" };
const LINUX: IFakeMachine = { platform: "linux", architecture: "x64" };
const INTEL_MAC: IFakeMachine = { architecture: "x64" };
const OLD_MAC: IFakeMachine = { macOsVersion: "14.7" };
const UNREADABLE_MAC: IFakeMachine = { macOsVersion: null };

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "test-preflight-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function readyMac(): IFakeSystem {
  const system = createFakeSystem({ xcodes: XCODES });
  const paths = getIosToolchainPaths(system.dataDirectory);
  for (const file of [paths.companionExecutable, paths.pythonExecutable, paths.clientExecutable]) {
    system.files.set(file, "");
  }
  writeIosSetupMarker(system);
  return system;
}

async function preflight(system: IFakeSystem, request: Partial<ITestPreflightRequest> = {}) {
  return await runTestPreflight({ repositoryRoot: root, changedFiles: [], namedTarget: "ios", ...request }, system);
}

/** The iOS decision alone. */
async function decideIos(system: IFakeSystem, request: Partial<ITestPreflightRequest> = {}) {
  const result = await preflight(system, request);
  expect(result.outcome).toBe(TestPreflightOutcomeEnum.Decided);
  expect(result.decisions).toHaveLength(1);
  expect(result.decisions[0].reason).not.toContain("\n");
  return result.decisions[0];
}

describe("where an iOS target runs", () => {
  it.each([
    ["ready Mac", readyMac, {}, RunHere],
    ["ready Mac, unattended", readyMac, { isUnattended: true }, RunHere],
    ["ready Mac, user chose here", readyMac, { locationChoice: Here }, RunHere],
    ["ready Mac, user chose infrastructure", readyMac, { locationChoice: Infrastructure }, RunOnInfrastructure],
    ["unprepared Mac", () => createFakeSystem(), {}, OfferSetup],
    ["unprepared Mac, unattended", () => createFakeSystem(), { isUnattended: true }, Stop],
    ["unprepared Mac, user chose here", () => createFakeSystem(), { locationChoice: Here }, OfferSetup],
    ["unprepared Mac, user chose here, unattended", () => createFakeSystem(), { locationChoice: Here, isUnattended: true }, Stop],
    ["unprepared Mac, user chose infrastructure", () => createFakeSystem(), { locationChoice: Infrastructure, isUnattended: true }, RunOnInfrastructure],
    ["Windows", () => createFakeSystem(WINDOWS), {}, RunOnInfrastructure],
    ["Windows, unattended", () => createFakeSystem(WINDOWS), { isUnattended: true }, RunOnInfrastructure],
    ["Windows, user chose here", () => createFakeSystem(WINDOWS), { locationChoice: Here }, Refuse],
    ["Linux", () => createFakeSystem(LINUX), {}, RunOnInfrastructure],
    ["Linux, user chose here", () => createFakeSystem(LINUX), { locationChoice: Here }, Refuse],
    ["Intel Mac", () => createFakeSystem(INTEL_MAC), {}, RunOnInfrastructure],
    ["Intel Mac, user chose here", () => createFakeSystem(INTEL_MAC), { locationChoice: Here }, Refuse],
    ["old macOS", () => createFakeSystem(OLD_MAC), {}, RunOnInfrastructure],
    ["old macOS, user chose here", () => createFakeSystem(OLD_MAC), { locationChoice: Here }, Refuse],
    ["unreadable macOS version", () => createFakeSystem(UNREADABLE_MAC), {}, AskUser],
    ["unreadable macOS version, unattended", () => createFakeSystem(UNREADABLE_MAC), { isUnattended: true }, Stop],
    ["unreadable macOS version, user chose here", () => createFakeSystem(UNREADABLE_MAC), { locationChoice: Here }, Refuse],
    ["unreadable macOS version, user chose infrastructure", () => createFakeSystem(UNREADABLE_MAC), { locationChoice: Infrastructure }, RunOnInfrastructure],
  ])("%s", async (_name, createSystem, request, expected) => {
    expect((await decideIos(createSystem(), request)).action).toBe(expected);
  });

  it.each([
    [WINDOWS, "this is Windows"],
    [LINUX, "this is Linux"],
    [INTEL_MAC, "Intel"],
    [OLD_MAC, "14.7"],
  ])("says why the machine cannot run it", async (machine, expected) => {
    expect((await decideIos(createFakeSystem(machine))).reason).toContain(expected);
    expect((await decideIos(createFakeSystem(machine), { locationChoice: Here })).reason).toContain(expected);
  });

  it("names what is missing and the alternative when it offers setup", async () => {
    const decision = await decideIos(createFakeSystem());

    expect(decision.reason).toContain("Xcode");
    expect(decision.reason).toContain("Muggle AI's infrastructure");
    expect(decision.machine?.state).toBe(IosMachineState.NeedsSetup);
  });

  it("says nothing was uploaded when an unattended run stops", async () => {
    expect((await decideIos(createFakeSystem(), { isUnattended: true })).reason).toContain("nothing was uploaded");
  });

  it("does not check the machine when the user chose infrastructure", async () => {
    const system = readyMac();

    await decideIos(system, { locationChoice: Infrastructure });

    expect(system.commands).toEqual([]);
  });
});

describe("web targets", () => {
  it.each([{}, { isUnattended: true }, { locationChoice: Here }, { locationChoice: Infrastructure }])(
    "keep the web rules and never check the machine: %j",
    async (request) => {
      const system = createFakeSystem();

      const result = await preflight(system, { namedTarget: "http://localhost:3000", ...request });

      expect(result.decisions).toMatchObject([{ target: AppTargetEnum.Web, action: UseWebRules }]);
      expect(result.decisions[0].machine).toBeUndefined();
      expect(system.commands).toEqual([]);
    },
  );
});

describe("both targets", () => {
  it("decides each on its own", async () => {
    const result = await preflight(createFakeSystem(), { namedTarget: "both", isUnattended: true });

    expect(result.decisions.map(({ target, action }) => [target, action])).toEqual([
      [AppTargetEnum.Ios, Stop],
      [AppTargetEnum.Web, UseWebRules],
    ]);
    expect(result.reason).toBe(result.decisions.map((decision) => decision.reason).join(" "));
  });
});

describe("finding the target", () => {
  it("reads it from the changed files", async () => {
    mkdirSync(join(root, "app"));
    writeFileSync(join(root, "app", "Info.plist"), "<dict><key>LSRequiresIPhoneOS</key><true/></dict>");

    const result = await preflight(readyMac(), { namedTarget: undefined, changedFiles: ["app/Cart.swift"] });

    expect(result.decisions).toMatchObject([{ target: AppTargetEnum.Ios, action: RunHere }]);
    expect(result.targetDetection.reason).toContain("app/Info.plist");
  });

  it.each([
    [false, TestPreflightOutcomeEnum.AskTarget],
    [true, TestPreflightOutcomeEnum.Stopped],
  ])("with nothing to go on, unattended %s", async (isUnattended, expected) => {
    const system = createFakeSystem();

    const result = await preflight(system, { namedTarget: undefined, isUnattended: isUnattended });

    expect(result).toMatchObject({ outcome: expected, decisions: [] });
    expect(result.reason).toContain("No web or iOS app was found");
    expect(system.commands).toEqual([]);
  });
});
