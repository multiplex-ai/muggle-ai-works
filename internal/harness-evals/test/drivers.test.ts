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

  it("validates through the harness's own CLI for the harnesses that document `mcp list`", () => {
    const cliValidatedHostIds = HARNESS_DRIVERS.filter((driver) => driver.configValidator).map((driver) => driver.hostId);
    expect(cliValidatedHostIds.sort()).toEqual([HostId.Codewhale, HostId.GeminiCli, HostId.Kiro, HostId.OpenCode, HostId.QwenCode].sort());
  });
});

describe("resolveHarnessMatrix", () => {
  it("derives each harness's levels from its driver", () => {
    const matrixByHost = new Map(resolveHarnessMatrix().map((matrixRow) => [matrixRow.hostId, matrixRow.levels]));
    expect(matrixByHost.get(HostId.GeminiCli)).toEqual([EvalLevel.Install, EvalLevel.Load, EvalLevel.Use]);
    expect(matrixByHost.get(HostId.MistralVibe)).toEqual([EvalLevel.Install, EvalLevel.Use]);
    expect(matrixByHost.get(HostId.Cursor)).toEqual([EvalLevel.Install]);
  });

  it("never runs Install for a plugin-delivered harness", () => {
    const installHostIds = hostsRunningLevel(EvalLevel.Install);
    expect(installHostIds).not.toContain(HostId.ClaudeCode);
    expect(installHostIds).not.toContain(HostId.Codex);
  });
});
