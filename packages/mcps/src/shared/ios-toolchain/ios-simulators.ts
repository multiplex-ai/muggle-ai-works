/** Simulators and runtimes, read and created through a given Xcode. */

import { compareAppleVersions } from "./apple-version.js";
import {
  DEVELOPER_DIR_ENV_VAR,
  IOS_RUNTIME_IDENTIFIER_PREFIX,
  IOS_TEMPLATE_SIMULATOR_NAME,
  IPHONE_PRODUCT_FAMILY,
  PLAIN_IPHONE_NAME_PATTERN,
} from "./ios-toolchain-constants.js";
import type {
  IIosToolchainCommandResult,
  IIosToolchainSystem,
  ISimulatorDeviceList,
  ISimulatorDeviceType,
  ISimulatorRuntime,
  ISimulatorRuntimeList,
  IXcodeInstall,
} from "./ios-toolchain-types.js";

export function runXcodeProgram(
  system: IIosToolchainSystem,
  xcode: IXcodeInstall,
  program: string,
  args: string[],
): Promise<IIosToolchainCommandResult> {
  return system.runCommand({
    command: `${xcode.developerDirectory}/usr/bin/${program}`,
    args: args,
    env: { [DEVELOPER_DIR_ENV_VAR]: xcode.developerDirectory },
  });
}

async function readSimctlList<TList>(system: IIosToolchainSystem, xcode: IXcodeInstall, subject: string): Promise<Partial<TList>> {
  const result = await runXcodeProgram(system, xcode, "simctl", ["list", subject, "-j"]);
  try {
    return JSON.parse(result.exitCode === 0 ? result.stdout : "{}") as Partial<TList>;
  } catch {
    return {};
  }
}

/** Runtimes that can boot, newest first. */
export async function listIosRuntimes(system: IIosToolchainSystem, xcode: IXcodeInstall): Promise<ISimulatorRuntime[]> {
  const list = await readSimctlList<ISimulatorRuntimeList>(system, xcode, "runtimes");
  return (list.runtimes ?? [])
    .filter((runtime) => runtime.isAvailable && runtime.identifier.startsWith(IOS_RUNTIME_IDENTIFIER_PREFIX))
    .sort((first, second) => compareAppleVersions(second.version, first.version));
}

/** The template's UDID, or undefined when it does not exist or its runtime is gone. */
export async function findTemplateSimulator(system: IIosToolchainSystem, xcode: IXcodeInstall): Promise<string | undefined> {
  const list = await readSimctlList<ISimulatorDeviceList>(system, xcode, "devices");
  return Object.values(list.devices ?? {})
    .flat()
    .find((device) => device.isAvailable && device.name === IOS_TEMPLATE_SIMULATOR_NAME)?.udid;
}

function choosePhone(deviceTypes: readonly ISimulatorDeviceType[]): ISimulatorDeviceType | undefined {
  const phones = deviceTypes.filter((deviceType) => deviceType.productFamily === IPHONE_PRODUCT_FAMILY);
  const modelNumber = (phone: ISimulatorDeviceType): number => Number(PLAIN_IPHONE_NAME_PATTERN.exec(phone.name)?.[1] ?? 0);
  return phones.sort((first, second) => modelNumber(second) - modelNumber(first))[0];
}

/** Creates the simulator every run clones, and returns its UDID. */
export async function createTemplateSimulator(system: IIosToolchainSystem, xcode: IXcodeInstall): Promise<string> {
  const [runtime] = await listIosRuntimes(system, xcode);
  if (!runtime) {
    throw new Error("No iOS simulator runtime is available.");
  }
  const phone = choosePhone(runtime.supportedDeviceTypes ?? []);
  if (!phone) {
    throw new Error(`iOS ${runtime.version} supports no iPhone simulator.`);
  }
  const creation = await runXcodeProgram(system, xcode, "simctl", [
    "create",
    IOS_TEMPLATE_SIMULATOR_NAME,
    phone.identifier,
    runtime.identifier,
  ]);
  const udid = creation.stdout.trim();
  if (creation.exitCode !== 0 || udid === "") {
    throw new Error(`The ${phone.name} simulator could not be created on iOS ${runtime.version}.`);
  }
  return udid;
}
