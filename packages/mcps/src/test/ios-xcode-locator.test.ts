import { describe, expect, it } from "vitest";

import { findXcode, XcodeProblem } from "../shared/ios-toolchain/index.js";
import { createFakeSystem } from "./ios-toolchain-fake-system.js";

const MACOS_VERSION = "15.6";

describe("findXcode", () => {
  it("reports Command Line Tools without an Xcode", async () => {
    const system = createFakeSystem({ selectedDirectory: "/Library/Developer/CommandLineTools" });
    expect(await findXcode(system, MACOS_VERSION)).toEqual({ rejected: [], isCommandLineToolsSelected: true });
  });

  it("uses an installed Xcode while Command Line Tools stay selected", async () => {
    const system = createFakeSystem({
      selectedDirectory: "/Library/Developer/CommandLineTools",
      xcodes: [{ appPath: "/Applications/Xcode.app", version: "26.3" }],
    });
    expect((await findXcode(system, MACOS_VERSION)).install).toEqual({
      appPath: "/Applications/Xcode.app",
      developerDirectory: "/Applications/Xcode.app/Contents/Developer",
      version: "26.3",
    });
    expect(system.commands.filter(({ command }) => command.endsWith("xcode-select")).map(({ args }) => args)).toEqual([["-p"]]);
  });

  it("takes the newest supported Xcode, comparing versions as numbers", async () => {
    const system = createFakeSystem({
      xcodes: [
        { appPath: "/Applications/Xcode_26.2.app", version: "26.2" },
        { appPath: "/Applications/Xcode_26.10.app", version: "26.10" },
        { appPath: "/Applications/Xcode_16.4.app", version: "16.4" },
      ],
    });
    const search = await findXcode(system, MACOS_VERSION);
    expect(search.install?.version).toBe("26.10");
    expect(search.rejected).toEqual([{ appPath: "/Applications/Xcode_16.4.app", version: "16.4", problem: XcodeProblem.TooOld }]);
  });

  it.each(["/Applications/Xcode_26.2.app/Contents/Developer", "/Applications/Xcode_26.2.app"])(
    "prefers the system's selection when it is supported (%s)",
    async (selectedDirectory) => {
      const system = createFakeSystem({
        selectedDirectory: selectedDirectory,
        xcodes: [
          { appPath: "/Applications/Xcode_26.3.app", version: "26.3" },
          { appPath: "/Applications/Xcode_26.2.app", version: "26.2" },
        ],
      });
      expect((await findXcode(system, MACOS_VERSION)).install?.version).toBe("26.2");
    },
  );

  it("passes over a selected Xcode that is too old", async () => {
    const system = createFakeSystem({
      selectedDirectory: "/Applications/Xcode_16.4.app/Contents/Developer",
      xcodes: [
        { appPath: "/Applications/Xcode_16.4.app", version: "16.4" },
        { appPath: "/Applications/Xcode_26.3.app", version: "26.3" },
      ],
    });
    expect((await findXcode(system, MACOS_VERSION)).install?.version).toBe("26.3");
  });

  it("uses an Xcode outside the applications folders only when the system selects it", async () => {
    const xcodes = [{ appPath: "/Volumes/Dev Tools/Xcode.app", version: "99.0" }];
    const selectedDirectory = "/Volumes/Dev Tools/Xcode.app/Contents/Developer";
    expect(await findXcode(createFakeSystem({ xcodes: xcodes }), MACOS_VERSION)).toEqual({
      rejected: [],
      isCommandLineToolsSelected: false,
    });
    const selected = await findXcode(createFakeSystem({ xcodes: xcodes, selectedDirectory: selectedDirectory }), MACOS_VERSION);
    expect(selected.install?.developerDirectory).toBe(selectedDirectory);
  });

  it("never searches the whole disk, where a download could pose as Xcode", async () => {
    const system = createFakeSystem();
    await findXcode(system, MACOS_VERSION);
    expect(system.commands.map(({ command }) => command)).toEqual(["/usr/bin/xcode-select"]);
  });

  it.each([
    [{ version: "26.5", minimumMacOs: "26.2" }, XcodeProblem.NeedsNewerMacOs],
    [{ version: "26.3", lacksSimctl: true }, XcodeProblem.Incomplete],
    [{}, XcodeProblem.Incomplete],
  ])("rejects %j as %s", async (xcode, problem) => {
    const system = createFakeSystem({ xcodes: [{ appPath: "/Applications/Xcode.app", ...xcode }] });
    const search = await findXcode(system, MACOS_VERSION);
    expect(search.install).toBeUndefined();
    expect(search.rejected).toMatchObject([{ appPath: "/Applications/Xcode.app", problem: problem }]);
  });

  it("ignores another app whose name starts with Xcode", async () => {
    const system = createFakeSystem({
      xcodes: [{ appPath: "/Applications/Xcodes.app", version: "30.0", bundleIdentifier: "com.example.xcodes" }],
    });
    expect(await findXcode(system, MACOS_VERSION)).toEqual({ rejected: [], isCommandLineToolsSelected: false });
  });
});
