import { describe, expect, it } from "vitest";

import {
  IosLocalRunInconclusiveReasonEnum,
  IosLocalRunProofStepEnum,
  IosLocalRunStatusEnum,
} from "../../../../packages/mcps/src/mcp/local/types/ios-local-run-types.js";
import { getIosToolchainPaths } from "../../../../packages/mcps/src/shared/ios-toolchain/index.js";
import { executeIosSetupCommand } from "../../../cli/ios-setup/ios-setup-command.js";
import { prepareIosSetup } from "../../../cli/ios-setup/ios-setup-plan.js";
import { IosSetupStatus, IosSetupStepId, IosSetupStepState } from "../../../cli/ios-setup/ios-setup-types.js";
import {
  createCapturedIo,
  createFakeSetup,
  FAKE_XCODE,
  isMarkedComplete,
  NO_DEVICES,
  NO_RUNTIMES,
  type IFakeSetup,
} from "./support/fake-ios-setup.js";

const EVERY_CHANGE = ["runtime", "driver", "studio", "template", "proof"];
const { Blocked, InPlace, ToRun, WaitingOnYou } = IosSetupStepState;

async function statesOf(setup: IFakeSetup): Promise<IosSetupStepState[]> {
  return (await prepareIosSetup(setup.dependencies)).plan.steps.map((step) => step.state);
}

describe("plan", () => {
  it("names Xcode as the user's step on a Mac with Command Line Tools only", async () => {
    const setup = createFakeSetup({ machine: { selectedDirectory: "/Library/Developer/CommandLineTools" } });
    const { plan } = await prepareIosSetup(setup.dependencies);
    expect(plan.steps.map((step) => step.state)).toEqual([InPlace, WaitingOnYou, WaitingOnYou, ToRun, ToRun, ToRun, ToRun, ToRun]);
    const xcodeAction = plan.steps[1].action;
    expect(xcodeAction).toContain("Xcode 26.0 to 26.3");
    expect(xcodeAction).toContain("https://developer.apple.com/download/all/");
    expect(xcodeAction).toContain("Applications folder");
  });

  it.each([
    ["15.2", "Update macOS to 15.6 or later"],
    ["26.1", "Xcode 26.0 to 26.3"],
    ["26.2", "Xcode 26.0 or later"],
  ])("names an Xcode that macOS %s can run", async (macOsVersion, text) => {
    const setup = createFakeSetup({ machine: { macOsVersion: macOsVersion } });
    expect((await prepareIosSetup(setup.dependencies)).plan.steps[1].action).toContain(text);
  });

  it("says why an installed Xcode was passed over", async () => {
    const setup = createFakeSetup({ machine: { xcodes: [{ appPath: "/Applications/Xcode.app", version: "16.4" }] } });
    expect((await prepareIosSetup(setup.dependencies)).plan.steps[1].action).toContain("/Applications/Xcode.app (16.4) is too old");
  });

  it("gives licence and first launch as one line that works with any Xcode path", async () => {
    const setup = createFakeSetup({
      machine: { xcodes: [{ appPath: "/Applications/Xcode Dev's.app", version: "26.3" }], isLicenceAccepted: false, isFirstLaunchDone: false },
    });
    const developer = `'/Applications/Xcode Dev'\\''s.app/Contents/Developer`;
    expect((await prepareIosSetup(setup.dependencies)).plan.steps[2].action).toContain(
      `sudo env DEVELOPER_DIR=${developer}' ${developer}/usr/bin/xcodebuild' -license accept && sudo env DEVELOPER_DIR=${developer}' ${developer}/usr/bin/xcodebuild' -runFirstLaunch`,
    );
  });

  it("asks only for the part that is missing", async () => {
    const setup = createFakeSetup({ machine: { xcodes: [FAKE_XCODE], isFirstLaunchDone: false } });
    const action = (await prepareIosSetup(setup.dependencies)).plan.steps[2].action;
    expect(action).toContain("-runFirstLaunch");
    expect(action).not.toContain("-license");
  });

  it("counts only what is left to install towards the disk it needs", async () => {
    const fresh = (await prepareIosSetup(createFakeSetup({ machine: {} }).dependencies)).plan.requiredDiskBytes;
    const withXcode = (await prepareIosSetup(createFakeSetup().dependencies)).plan.requiredDiskBytes;
    const complete = createFakeSetup();
    complete.markComplete();
    expect(fresh).toBeGreaterThan(withXcode);
    expect((await prepareIosSetup(complete.dependencies)).plan.requiredDiskBytes).toBe(0);
  });

  it("is all in place once complete", async () => {
    const setup = createFakeSetup();
    setup.markComplete();
    expect(new Set(await statesOf(setup))).toEqual(new Set([InPlace]));
  });

  it("proves again whenever an earlier step has work", async () => {
    const setup = createFakeSetup();
    setup.markComplete();
    setup.state.isStudioInstalled = false;
    expect(await statesOf(setup)).toEqual([InPlace, InPlace, InPlace, InPlace, InPlace, ToRun, InPlace, ToRun]);
  });

  it("asks for an upgrade when the installed Studio cannot run iOS", async () => {
    const setup = createFakeSetup({ isStudioInstalled: true, doesInstalledStudioRunIos: false });
    const studio = (await prepareIosSetup(setup.dependencies)).plan.steps.find(({ stepId }) => stepId === IosSetupStepId.Studio);
    expect(studio).toMatchObject({ state: WaitingOnYou, action: expect.stringContaining("muggle upgrade") });
  });

  it.each([{ platform: "linux" as const }, { architecture: "x64" }, { macOsVersion: "14.7" }])(
    "stops at the machine when it can never run iOS: %j",
    async (machine) => {
      const setup = createFakeSetup({ machine: machine });
      expect(await statesOf(setup)).toEqual([Blocked]);
      expect(await executeIosSetupCommand({ yes: true }, createCapturedIo(setup))).toBe(1);
      expect(setup.changes).toEqual([]);
    },
  );
});

describe("muggle ios-setup", () => {
  it("shows sizes and disk, confirms once, runs every step, and marks the setup finished", async () => {
    const setup = createFakeSetup();
    const io = createCapturedIo(setup);
    expect(await executeIosSetupCommand({}, io)).toBe(0);
    expect(io.questions).toHaveLength(1);
    expect(io.lines.join("\n")).toMatch(/about 8 GB to download.*\n[\s\S]*Needs about \d+ GB of free disk; 200 GB is free/);
    expect(setup.changes).toEqual(EVERY_CHANGE);
    expect(setup.wasMarkedDuringProof).toBe(false);
    expect(isMarkedComplete(setup)).toBe(true);
  });

  it("gives Studio the one driver folder, the Xcode found and the template", async () => {
    const setup = createFakeSetup();
    await executeIosSetupCommand({ yes: true }, createCapturedIo(setup));
    expect(setup.proofJobs).toEqual([
      {
        kind: "proof",
        runId: expect.any(String),
        resultFilePath: expect.stringContaining(`${setup.proofJobs[0].runId}_ios_result.json`),
        toolPaths: {
          xcodePath: FAKE_XCODE.appPath,
          driverDir: getIosToolchainPaths(setup.system.dataDirectory).driverDirectory,
        },
        templateSimulatorUdid: "TEMPLATE-UDID",
      },
    ]);
  });

  it("downloads the simulator through the Xcode it found", async () => {
    const setup = createFakeSetup();
    await executeIosSetupCommand({ yes: true }, createCapturedIo(setup));
    expect(setup.installCommands[0]).toMatchObject({
      command: "/Applications/Xcode.app/Contents/Developer/usr/bin/xcodebuild",
      args: ["-downloadPlatform", "iOS", "-architectureVariant", "arm64"],
      env: { DEVELOPER_DIR: "/Applications/Xcode.app/Contents/Developer" },
    });
  });

  it.each([{ machine: {} }, { machine: { xcodes: [FAKE_XCODE], isLicenceAccepted: false } }])(
    "stops cleanly at the user's step without asking or changing anything, then resumes: %j",
    async (overrides) => {
      const setup = createFakeSetup({
        machine: { ...overrides.machine, simctlOutput: NO_RUNTIMES, devicesOutput: NO_DEVICES },
      });
      const io = createCapturedIo(setup);
      expect(await executeIosSetupCommand({}, io)).toBe(0);
      expect(io.questions).toEqual([]);
      expect(setup.changes).toEqual([]);
      expect(io.lines.at(-1)).toContain("run `muggle ios-setup` again");

      const resumed = createFakeSetup();
      expect(await executeIosSetupCommand({ yes: true }, createCapturedIo(resumed))).toBe(0);
      expect(resumed.changes).toEqual(EVERY_CHANGE);
    },
  );

  it("changes nothing on a dry run, a refusal, or with no terminal to ask", async () => {
    const setup = createFakeSetup();
    setup.markDriverInstalled();
    expect(await executeIosSetupCommand({ dryRun: true }, createCapturedIo(setup))).toBe(0);
    expect(await executeIosSetupCommand({}, createCapturedIo(setup, false))).toBe(0);
    const unattended = createCapturedIo(setup, true, false);
    expect(await executeIosSetupCommand({}, unattended)).toBe(1);
    expect(unattended.errors[0]).toContain("--yes");
    expect(setup.changes).toEqual([]);
  });

  it("refuses before asking when the disk is too small", async () => {
    const setup = createFakeSetup({ freeDiskGb: 5 });
    const io = createCapturedIo(setup);
    expect(await executeIosSetupCommand({}, io)).toBe(1);
    expect(io.questions).toEqual([]);
    expect(io.lines.join("\n")).toContain("5 GB is free");
    expect(setup.changes).toEqual([]);
  });

  it("goes on when the free disk cannot be read", async () => {
    expect(await executeIosSetupCommand({ yes: true }, createCapturedIo(createFakeSetup({ freeDiskGb: undefined })))).toBe(0);
  });

  it("stops at a failed step, and a rerun does only what is missing", async () => {
    const setup = createFakeSetup({ proofResult: undefined });
    const io = createCapturedIo(setup);
    expect(await executeIosSetupCommand({ yes: true }, io)).toBe(1);
    expect(isMarkedComplete(setup)).toBe(false);

    setup.state.proofResult = {};
    setup.changes.length = 0;
    expect(await executeIosSetupCommand({ yes: true }, createCapturedIo(setup))).toBe(0);
    expect(setup.changes).toEqual(["proof"]);
    expect(isMarkedComplete(setup)).toBe(true);
  });

  it("runs nothing after a step that failed", async () => {
    const setup = createFakeSetup({ runtimeDownloadExitCode: 1 });
    const io = createCapturedIo(setup);
    expect(await executeIosSetupCommand({ yes: true }, io)).toBe(1);
    expect(setup.changes).toEqual(["runtime"]);
    expect(io.lines.join("\n")).toContain("no network");
  });

  it.each([
    [{ status: IosLocalRunStatusEnum.Cancelled }, "cancelled"],
    [{ runId: "another-run" }, "no usable result"],
    [
      {
        status: IosLocalRunStatusEnum.Inconclusive,
        inconclusiveReason: IosLocalRunInconclusiveReasonEnum.HarnessFault,
        failedStep: IosLocalRunProofStepEnum.Tap,
        evidence: "The driver did not answer.",
      },
      "tap",
    ],
  ])("does not mark the setup finished when the proof gives %j", async (proofResult, text) => {
    const setup = createFakeSetup({ proofResult: proofResult });
    const io = createCapturedIo(setup);
    expect(await executeIosSetupCommand({ yes: true }, io)).toBe(1);
    expect(io.lines.join("\n")).toContain(text);
    expect(isMarkedComplete(setup)).toBe(false);
  });

  it("no longer counts as finished once a repair starts", async () => {
    const setup = createFakeSetup({ proofResult: undefined });
    setup.markComplete();
    setup.system.files.delete(getIosToolchainPaths(setup.system.dataDirectory).clientExecutable);
    expect(await executeIosSetupCommand({ yes: true }, createCapturedIo(setup))).toBe(1);
    expect(setup.changes).toEqual(["driver", "proof"]);
    expect(isMarkedComplete(setup)).toBe(false);
  });

  it("does nothing once complete", async () => {
    const setup = createFakeSetup();
    setup.markComplete();
    const io = createCapturedIo(setup);
    expect(await executeIosSetupCommand({}, io)).toBe(0);
    expect(io.questions).toEqual([]);
    expect(setup.changes).toEqual([]);
    expect(isMarkedComplete(setup)).toBe(true);
  });

  it.each([
    [{ json: true, dryRun: true }, "steps"],
    [{ json: true, yes: true }, "status"],
  ])("prints one JSON document with %j", async (options, key) => {
    const io = createCapturedIo(createFakeSetup());
    await executeIosSetupCommand(options, io);
    expect(io.lines).toHaveLength(1);
    expect(JSON.parse(io.lines[0])).toHaveProperty(key);
  });

  it("reports waiting on the user in JSON", async () => {
    const io = createCapturedIo(createFakeSetup({ machine: {} }));
    expect(await executeIosSetupCommand({ json: true }, io)).toBe(0);
    expect(JSON.parse(io.lines[0]).status).toBe(IosSetupStatus.WaitingOnYou);
  });
});
