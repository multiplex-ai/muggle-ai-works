import { describe, expect, it } from "vitest";

import {
  createTemplateSimulator,
  findTemplateSimulator,
  getIosToolchainPaths,
  IOS_TEMPLATE_SIMULATOR_NAME,
  type IXcodeInstall,
} from "../shared/ios-toolchain/index.js";
import { createFakeSystem } from "./ios-toolchain-fake-system.js";

const XCODE: IXcodeInstall = {
  appPath: "/Applications/Xcode.app",
  developerDirectory: "/Applications/Xcode.app/Contents/Developer",
  version: "26.3",
};
const RUNTIME_PREFIX = "com.apple.CoreSimulator.SimRuntime.iOS-";

function runtime(version: string, deviceNames: string[], isAvailable = true) {
  return {
    identifier: `${RUNTIME_PREFIX}${version.replace(".", "-")}`,
    version: version,
    isAvailable: isAvailable,
    supportedDeviceTypes: deviceNames.map((name) => ({
      name: name,
      identifier: `type.${name.replaceAll(" ", "-")}`,
      productFamily: name.startsWith("iPad") ? "iPad" : "iPhone",
    })),
  };
}

describe("template simulator", () => {
  it("is created from the newest plain iPhone on the newest available runtime", async () => {
    const system = createFakeSystem({
      simctlOutput: JSON.stringify({
        runtimes: [
          runtime("26.10", ["iPad Pro", "iPhone 9", "iPhone 17", "iPhone 17 Pro"]),
          runtime("26.2", ["iPhone 18"]),
          runtime("27.0", ["iPhone 19"], false),
        ],
      }),
    });
    expect(await createTemplateSimulator(system, XCODE)).toBe("CREATED-UDID");
    expect(system.commands.at(-1)?.args).toEqual(["create", IOS_TEMPLATE_SIMULATOR_NAME, "type.iPhone-17", `${RUNTIME_PREFIX}26-10`]);
  });

  it("falls back to any iPhone the runtime supports", async () => {
    const system = createFakeSystem({ simctlOutput: JSON.stringify({ runtimes: [runtime("26.3", ["iPad Air", "iPhone Air"])] }) });
    await createTemplateSimulator(system, XCODE);
    expect(system.commands.at(-1)?.args).toContain("type.iPhone-Air");
  });

  it("refuses without a runtime", async () => {
    await expect(createTemplateSimulator(createFakeSystem({ simctlOutput: '{"runtimes":[]}' }), XCODE)).rejects.toThrow("iOS simulator runtime");
  });

  it.each([
    [{ name: IOS_TEMPLATE_SIMULATOR_NAME, udid: "A", isAvailable: true }, "A"],
    [{ name: IOS_TEMPLATE_SIMULATOR_NAME, udid: "A", isAvailable: false }, undefined],
    [{ name: "iPhone 17", udid: "A", isAvailable: true }, undefined],
  ])("finds only an available simulator with Muggle's name: %j", async (device, udid) => {
    const system = createFakeSystem({ devicesOutput: JSON.stringify({ devices: { [`${RUNTIME_PREFIX}26-3`]: [device] } }) });
    expect(await findTemplateSimulator(system, XCODE)).toBe(udid);
  });
});

describe("driver folder", () => {
  it("holds both programs Studio looks up", () => {
    const paths = getIosToolchainPaths("/Users/dev/My Files/.muggle-ai");
    expect([paths.clientExecutable, paths.companionExecutable].map((file) => file.slice(paths.driverDirectory.length + 1))).toEqual([
      "idb",
      "idb_companion",
    ]);
  });
});
