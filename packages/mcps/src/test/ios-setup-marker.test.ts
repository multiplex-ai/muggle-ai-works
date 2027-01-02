import { describe, expect, it } from "vitest";

import {
  computePinsFingerprint,
  getIosToolchainPaths,
  invalidateIosSetupMarker,
  IOS_TOOLCHAIN_PINS,
  IosSetupMarkerStatus,
  readIosSetupMarkerStatus,
  writeIosSetupMarker,
  type IIosToolchainPins,
} from "../shared/ios-toolchain/index.js";
import { createFakeSystem } from "./ios-toolchain-fake-system.js";

const allPins = [
  IOS_TOOLCHAIN_PINS.companion,
  IOS_TOOLCHAIN_PINS.python,
  IOS_TOOLCHAIN_PINS.client,
  ...IOS_TOOLCHAIN_PINS.clientDependencies,
];

describe("iOS toolchain pins", () => {
  it.each(allPins)("fixes $name to one https file by hash", (pin) => {
    expect(pin.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(pin.sourceUrl).toMatch(/^https:\/\//);
    expect(pin.sourceUrl).toContain(pin.version);
    expect(pin.sizeBytes).toBeGreaterThan(0);
  });
});

describe("iOS setup marker", () => {
  const changedPins: [string, IIosToolchainPins][] = [
    ["companion version", { ...IOS_TOOLCHAIN_PINS, companion: { ...IOS_TOOLCHAIN_PINS.companion, version: "1.8.1" } }],
    ["Python hash", { ...IOS_TOOLCHAIN_PINS, python: { ...IOS_TOOLCHAIN_PINS.python, sha256: "0".repeat(64) } }],
    ["client dependency", { ...IOS_TOOLCHAIN_PINS, clientDependencies: IOS_TOOLCHAIN_PINS.clientDependencies.slice(1) }],
  ];

  it("is missing until written, then current", () => {
    const system = createFakeSystem();
    expect(readIosSetupMarkerStatus(system)).toBe(IosSetupMarkerStatus.Missing);
    writeIosSetupMarker(system);
    expect(readIosSetupMarkerStatus(system)).toBe(IosSetupMarkerStatus.Current);
  });

  it("reads as stale once invalidated, and stays missing when setup never finished", () => {
    const system = createFakeSystem();
    invalidateIosSetupMarker(system);
    expect(readIosSetupMarkerStatus(system)).toBe(IosSetupMarkerStatus.Missing);
    writeIosSetupMarker(system);
    invalidateIosSetupMarker(system);
    expect(readIosSetupMarkerStatus(system)).toBe(IosSetupMarkerStatus.Stale);
  });

  it.each(changedPins)("goes stale and moves to a new toolchain folder when the %s changes", (_label, pins) => {
    const system = createFakeSystem();
    writeIosSetupMarker(system);
    expect(readIosSetupMarkerStatus(system, pins)).toBe(IosSetupMarkerStatus.Stale);
    expect(getIosToolchainPaths(system.dataDirectory, pins).toolchainDirectory).not.toBe(
      getIosToolchainPaths(system.dataDirectory).toolchainDirectory,
    );
  });

  it("ignores a moved download with the same contents", () => {
    const movedPins = { ...IOS_TOOLCHAIN_PINS, client: { ...IOS_TOOLCHAIN_PINS.client, sourceUrl: "https://example.com/client.whl" } };
    expect(computePinsFingerprint(movedPins)).toBe(computePinsFingerprint(IOS_TOOLCHAIN_PINS));
  });

  it.each(["", "{", "null", "[]", "{}"])("treats unreadable contents %j as missing", (contents) => {
    const system = createFakeSystem();
    system.writeTextFile(getIosToolchainPaths(system.dataDirectory).setupMarkerFile, contents);
    expect(readIosSetupMarkerStatus(system)).toBe(IosSetupMarkerStatus.Missing);
  });
});
