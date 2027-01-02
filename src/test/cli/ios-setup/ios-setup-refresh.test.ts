import { describe, expect, it } from "vitest";

import { IOS_TOOLCHAIN_PINS, type IIosToolchainPins } from "../../../../packages/mcps/src/shared/ios-toolchain/index.js";
import { refreshIosSetup } from "../../../cli/ios-setup/ios-setup-refresh.js";
import { refreshIosSetupAfterUpgrade } from "../../../cli/ios-setup/ios-upgrade-refresh.js";
import { createCapturedIo, createFakeSetup, isMarkedComplete, NO_RUNTIMES, type IFakeSetup } from "./support/fake-ios-setup.js";

const NEW_PINS: IIosToolchainPins = { ...IOS_TOOLCHAIN_PINS, companion: { ...IOS_TOOLCHAIN_PINS.companion, version: "1.9.0" } };

/** A Mac whose setup finished under an earlier release's pins. */
function createOutdatedSetup(): IFakeSetup {
  const setup = createFakeSetup();
  setup.markComplete();
  setup.usePins(NEW_PINS);
  return setup;
}

describe("refreshIosSetup", () => {
  it("does nothing where iOS testing was never set up", async () => {
    const setup = createFakeSetup();
    const io = createCapturedIo(setup);
    expect(await refreshIosSetup(io)).toBe(0);
    expect(io.lines).toEqual([]);
    expect(setup.system.commands).toEqual([]);
    expect(setup.changes).toEqual([]);
  });

  it("does nothing when the driver is current", async () => {
    const setup = createFakeSetup();
    setup.markComplete();
    expect(await refreshIosSetup(createCapturedIo(setup))).toBe(0);
    expect(setup.changes).toEqual([]);
  });

  it("installs and proves a new driver without asking", async () => {
    const setup = createOutdatedSetup();
    const io = createCapturedIo(setup);
    expect(await refreshIosSetup(io)).toBe(0);
    expect(io.questions).toEqual([]);
    expect(setup.changes).toEqual(["driver", "proof"]);
    expect(isMarkedComplete(setup)).toBe(true);
  });

  it.each(["simulator", "xcode"])("leaves everything alone when the %s is missing too, since that download needs a yes", async (missing) => {
    const setup = createOutdatedSetup();
    if (missing === "simulator") {
      setup.state.machine.simctlOutput = NO_RUNTIMES;
    } else {
      setup.state.machine.xcodes!.length = 0;
    }
    const io = createCapturedIo(setup);
    expect(await refreshIosSetup(io)).toBe(0);
    expect(setup.changes).toEqual([]);
    expect(io.lines.join("\n")).toContain("muggle ios-setup");
  });

  it("reports a failed refresh and tries again next time", async () => {
    const setup = createOutdatedSetup();
    setup.state.proofResult = undefined;
    const io = createCapturedIo(setup);
    expect(await refreshIosSetup(io)).toBe(1);
    expect(io.lines.join("\n")).toContain("no usable result");
    expect(isMarkedComplete(setup)).toBe(false);

    setup.state.proofResult = {};
    expect(await refreshIosSetup(createCapturedIo(setup))).toBe(0);
    expect(isMarkedComplete(setup)).toBe(true);
  });
});

describe("refreshIosSetupAfterUpgrade", () => {
  function runAfterUpgrade(setup: IFakeSetup, exitCode = 0) {
    const cliCalls: (readonly string[])[] = [];
    const warnings: string[] = [];
    const finished = refreshIosSetupAfterUpgrade(
      setup.system.dataDirectory,
      {
        runCli: async (args) => {
          cliCalls.push(args);
          return exitCode;
        },
        warn: (line) => warnings.push(line),
      },
      setup.system,
    );
    return { cliCalls: cliCalls, warnings: warnings, finished: finished };
  }

  it("starts nothing where iOS testing is off", async () => {
    const run = runAfterUpgrade(createFakeSetup());
    await run.finished;
    expect(run.cliCalls).toEqual([]);
  });

  it("hands the refresh to the version just installed, which has the new pins", async () => {
    const run = runAfterUpgrade(createOutdatedSetup());
    await run.finished;
    expect(run.cliCalls).toEqual([["ios-setup", "--refresh"]]);
    expect(run.warnings).toEqual([]);
  });

  it("only warns when the refresh fails", async () => {
    const run = runAfterUpgrade(createOutdatedSetup(), 1);
    await run.finished;
    expect(run.warnings.join()).toContain("muggle ios-setup");
  });
});
