import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockBuild } = vi.hoisted(() => ({ mockBuild: vi.fn() }));

vi.mock("../../../packages/mcps/src/shared/ios-build/index.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../packages/mcps/src/shared/ios-build/index.js")>()),
  buildIosApp: mockBuild,
}));

import {
  IosAppProblem,
  IosBuildCommandProblem,
  IosBuildCommandSource,
  IosBuildOutcome,
  type IIosBuildPlan,
  type IosBuildResult,
} from "../../../packages/mcps/src/shared/ios-build/index.js";
import {
  IosMachineState,
  IosUnsupportedReason,
} from "../../../packages/mcps/src/shared/ios-toolchain/index.js";
import { iosBuildCommand, renderIosBuildSummary } from "../../cli/ios-build";

const PLAN: IIosBuildPlan = {
  command: "bash build.sh",
  workingDirectory: "/repo/app",
  source: IosBuildCommandSource.Supplied,
  fingerprint: "abc123",
};
const BUILT: IosBuildResult = {
  outcome: IosBuildOutcome.Built,
  plan: PLAN,
  appPath: "/builds/Shop.app",
  bundleIdentifier: "com.example.shop",
  logFile: "/builds/build.log",
};
const FAILED: IosBuildResult = {
  outcome: IosBuildOutcome.BuildFailed,
  plan: PLAN,
  exitCode: 65,
  isTimedOut: false,
  logFile: "/builds/build.log",
  logTail: "error: no such module",
};

describe("renderIosBuildSummary", () => {
  it("shows the whole command and how to approve it", () => {
    const summary = renderIosBuildSummary({ outcome: IosBuildOutcome.NeedsApproval, plan: { ...PLAN, appPath: "out/Shop.app" } });
    expect(summary).toContain("bash build.sh");
    expect(summary).toContain("/repo/app");
    expect(summary).toContain("out/Shop.app");
    expect(summary).toContain("--approve abc123");
  });

  it("says a failed build is not a test result", () => {
    const summary = renderIosBuildSummary(FAILED);
    expect(summary).toContain("No test ran");
    expect(summary).toContain("error: no such module");
    expect(summary).toContain("/builds/build.log");
  });

  it("says which machines can build, rather than naming an internal code", () => {
    const summary = renderIosBuildSummary({
      outcome: IosBuildOutcome.XcodeNotReady,
      machine: { state: IosMachineState.CannotRun, reason: IosUnsupportedReason.NotMac },
    });
    expect(summary).toContain("a Mac with Apple silicon");
    expect(summary).not.toContain(IosUnsupportedReason.NotMac);
  });

  it("names the apps it could not choose between", () => {
    const summary = renderIosBuildSummary({
      outcome: IosBuildOutcome.AppRejected,
      plan: PLAN,
      problem: IosAppProblem.Several,
      appPaths: ["/builds/Admin.app", "/builds/Shop.app"],
      logFile: "/builds/build.log",
    });
    expect(summary).toContain("/builds/Admin.app");
    expect(summary).toContain("--app-path");
  });
});

describe("iosBuildCommand", () => {
  let written: string;
  beforeEach(() => {
    written = "";
    process.exitCode = undefined;
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      written += String(chunk);
      return true;
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    mockBuild.mockReset();
    process.exitCode = undefined;
  });

  it("passes its flags through and prints the result as JSON", async () => {
    mockBuild.mockResolvedValue(BUILT);
    await iosBuildCommand({ appDir: process.cwd(), command: "bash build.sh", appPath: "out/Shop.app", approve: "abc123", json: true });
    expect(mockBuild.mock.calls[0][0]).toMatchObject({
      appDirectory: process.cwd(),
      command: "bash build.sh",
      appPath: "out/Shop.app",
      approvedFingerprint: "abc123",
    });
    expect(JSON.parse(written)).toEqual(BUILT);
    expect(process.exitCode).toBeUndefined();
  });

  it.each<[IosBuildResult, number]>([
    [FAILED, 1],
    [{ outcome: IosBuildOutcome.NeedsApproval, plan: PLAN }, 2],
    [{ outcome: IosBuildOutcome.NeedsCommand }, 2],
    [{ outcome: IosBuildOutcome.CommandRejected, problem: IosBuildCommandProblem.Empty }, 2],
    [
      {
        outcome: IosBuildOutcome.XcodeNotReady,
        machine: { state: IosMachineState.CannotRun, reason: IosUnsupportedReason.NotMac },
      },
      2,
    ],
  ])("exits apart for a failed build and one that never started: %o", async (result, exitCode) => {
    mockBuild.mockResolvedValue(result);
    await iosBuildCommand({});
    expect(process.exitCode).toBe(exitCode);
  });

  it("refuses a folder that does not exist, without calling it a failed build", async () => {
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    await iosBuildCommand({ appDir: "/no/such/folder", json: true });
    expect(stderr.mock.calls.join("")).toContain("/no/such/folder");
    expect(written).toBe("");
    expect(process.exitCode).toBe(2);
    expect(mockBuild).not.toHaveBeenCalled();
  });

  it("cancels the build on Ctrl-C and leaves no listener behind", async () => {
    const listenersBefore = process.listenerCount("SIGINT");
    mockBuild.mockImplementation(async ({ cancellationSignal }: { cancellationSignal: AbortSignal }) => {
      process.emit("SIGINT");
      expect(cancellationSignal.aborted).toBe(true);
      return { outcome: IosBuildOutcome.Cancelled, plan: PLAN };
    });
    await iosBuildCommand({});
    expect(process.exitCode).toBe(130);
    expect(process.listenerCount("SIGINT")).toBe(listenersBefore);
  });
});
