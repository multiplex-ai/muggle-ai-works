import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { HOST_CATALOG } from "../../../packages/mcps/src/shared/hosts/constants.js";
import { HostId, ToolsDelivery } from "../../../packages/mcps/src/shared/hosts/types.js";
import { HARNESS_DRIVERS } from "../src/drivers/constants.js";
import { findHarnessDriver, hostsRunningLevel, resolveHarnessMatrix } from "../src/drivers/registry.js";
import { EvalLevel } from "../src/types.js";

const driversDirectory = fileURLToPath(new URL("../src/drivers/", import.meta.url));

describe("HARNESS_DRIVERS", () => {
  it("has a driver for every catalog harness whose config Works writes", () => {
    const configFileHostIds = HOST_CATALOG.filter((entry) => entry.toolsDelivery === ToolsDelivery.ConfigFile).map((entry) => entry.id);
    expect(configFileHostIds.filter((hostId) => !findHarnessDriver(hostId))).toEqual([]);
  });

  it("has one driver per harness, each in drivers/<host id>/", () => {
    const driverHostIds = HARNESS_DRIVERS.map((driver) => driver.hostId);
    expect(new Set(driverHostIds).size).toBe(driverHostIds.length);
    for (const hostId of driverHostIds) {
      expect(existsSync(path.join(driversDirectory, hostId, "constants.ts")), hostId).toBe(true);
    }
  });

  it("pins every CLI install to an exact version the command names", () => {
    for (const driver of HARNESS_DRIVERS.filter((candidate) => candidate.cliInstall)) {
      expect(driver.cliInstall!.version, driver.hostId).toMatch(/^\d+\.\d+\.\d+$/);
      expect(driver.cliInstall!.command, driver.hostId).toContain(driver.cliInstall!.version);
    }
  });

  it("validates through the harness's own CLI where its `mcp list` runs signed out", () => {
    const cliValidatedHostIds = HARNESS_DRIVERS.filter((driver) => driver.configValidator).map((driver) => driver.hostId);
    expect(cliValidatedHostIds.sort()).toEqual([HostId.Codewhale, HostId.GeminiCli, HostId.OpenCode, HostId.QwenCode].sort());
  });
});

describe("resolveHarnessMatrix", () => {
  it("derives each harness's levels from the capabilities its driver declares", () => {
    const matrixByHost = new Map(resolveHarnessMatrix().map((matrixRow) => [matrixRow.hostId, matrixRow.levels]));
    expect(matrixByHost.get(HostId.GeminiCli)).toEqual([EvalLevel.Install, EvalLevel.Load, EvalLevel.Use]);
    expect(matrixByHost.get(HostId.MistralVibe)).toEqual([EvalLevel.Install]);
    expect(matrixByHost.get(HostId.Cursor)).toEqual([EvalLevel.Install]);
  });

  it("places a harness at Load or Use exactly when its driver declares that capability", () => {
    for (const driver of HARNESS_DRIVERS) {
      expect(hostsRunningLevel(EvalLevel.Load).includes(driver.hostId), driver.hostId).toBe(driver.load !== undefined);
      expect(hostsRunningLevel(EvalLevel.Use).includes(driver.hostId), driver.hostId).toBe(driver.use !== undefined);
    }
  });

  it("gives every driver that runs a harness's CLI a pinned install", () => {
    const cliDrivenDrivers = HARNESS_DRIVERS.filter((driver) => driver.load || driver.use || driver.configValidator);
    expect(cliDrivenDrivers.filter((driver) => !driver.cliInstall).map((driver) => driver.hostId)).toEqual([]);
  });

  it("drives Claude Code and Codex headless for the gate and routing evals, at no matrix level", () => {
    const matrixByHost = new Map(resolveHarnessMatrix().map((matrixRow) => [matrixRow.hostId, matrixRow.levels]));
    for (const hostId of [HostId.ClaudeCode, HostId.Codex]) {
      expect(matrixByHost.get(hostId), hostId).toEqual([]);
      expect(findHarnessDriver(hostId)?.headlessSession, hostId).toBeDefined();
    }
  });

  it("gives every driver with Use support the headless session the Use eval runs", () => {
    expect(HARNESS_DRIVERS.filter((driver) => driver.use && !driver.headlessSession).map((driver) => driver.hostId)).toEqual([]);
  });

  it("never runs Install for a plugin-delivered harness", () => {
    const installHostIds = hostsRunningLevel(EvalLevel.Install);
    expect(installHostIds).not.toContain(HostId.ClaudeCode);
    expect(installHostIds).not.toContain(HostId.Codex);
  });
});
