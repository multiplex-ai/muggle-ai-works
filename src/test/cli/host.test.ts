import { mkdirSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { HostConfigChange, HostId } from "../../../packages/mcps/src/shared/hosts/types.js";
import type { IHostPathEnvironment } from "../../../packages/mcps/src/shared/hosts/types.js";
import { AGENTS_MD_BLOCK_END, AGENTS_MD_BLOCK_START, AGENTS_MD_WORKS_BLOCK } from "../../cli/host-constants.js";
import { installHosts, listHosts, renderHostConfigSnippet, resolveRequestedHosts, uninstallHosts } from "../../cli/host.js";

let pathEnvironment: IHostPathEnvironment;

beforeEach(() => {
  pathEnvironment = { homeDirectory: mkdtempSync(path.join(tmpdir(), "muggle-host-cli-")), platform: "linux", env: {} };
});

afterEach(() => {
  rmSync(pathEnvironment.homeDirectory, { recursive: true, force: true });
});

describe("resolveRequestedHosts", () => {
  it("accepts catalog ids in any case", () => {
    expect(resolveRequestedHosts([" Cursor "]).map((entry) => entry.id)).toEqual([HostId.Cursor]);
  });

  it("names the supported ids when one is unknown", () => {
    expect(() => resolveRequestedHosts(["vim"])).toThrow(/Unknown host "vim"\. Supported: claude-code, codex, cursor/);
  });
});

describe("installHosts", () => {
  it("installs into detected harnesses only when none is named", () => {
    mkdirSync(path.join(pathEnvironment.homeDirectory, ".gemini"));
    mkdirSync(path.join(pathEnvironment.homeDirectory, ".kiro"));
    const results = installHosts([], pathEnvironment);
    expect(results.map((result) => [result.hostId, result.change])).toEqual([
      [HostId.GeminiCli, HostConfigChange.Added],
      [HostId.Kiro, HostConfigChange.Added],
    ]);
  });

  it("installs into a named harness even when it is not detected", () => {
    expect(installHosts(["junie"], pathEnvironment)[0].change).toBe(HostConfigChange.Added);
  });

  it("returns nothing when nothing is named or detected", () => {
    expect(installHosts([], pathEnvironment)).toEqual([]);
  });
});

describe("uninstallHosts", () => {
  it("visits every harness whose config Works writes when none is named", () => {
    installHosts(["cursor"], pathEnvironment);
    const results = uninstallHosts([], pathEnvironment);
    expect(results.find((result) => result.hostId === HostId.Cursor)?.change).toBe(HostConfigChange.Removed);
    expect(results.some((result) => result.hostId === HostId.Codex)).toBe(false);
  });
});

describe("listHosts", () => {
  it("reports tier, detection and target for every catalog harness", () => {
    const listings = listHosts(pathEnvironment, (candidate) => candidate === path.join(pathEnvironment.homeDirectory, ".cursor"));
    const cursorListing = listings.find((listing) => listing.id === HostId.Cursor);
    expect(cursorListing).toMatchObject({ tier: "guided", isDetected: true, configPath: path.join(pathEnvironment.homeDirectory, ".cursor", "mcp.json") });
    expect(listings.find((listing) => listing.id === HostId.Codex)?.pluginInstallHint).toContain("codex plugin");
  });
});

describe("renderHostConfigSnippet", () => {
  it("prints the generic MCP client form without a host stamp", () => {
    expect(JSON.parse(renderHostConfigSnippet(undefined))).toEqual({ mcpServers: { muggle: { command: "muggle", args: ["serve"], env: {} } } });
  });

  it("prints a named harness's own key and shape", () => {
    expect(JSON.parse(renderHostConfigSnippet("vscode"))).toEqual({
      servers: { muggle: { type: "stdio", command: "muggle", args: ["serve"], env: { MUGGLE_MCP_HOST: "vscode" } } },
    });
  });

  it("prints a TOML harness's server table", () => {
    expect(renderHostConfigSnippet("mistral-vibe")).toBe([
      "[[mcp_servers]]",
      "name = \"muggle\"",
      "transport = \"stdio\"",
      "command = \"muggle\"",
      "args = [\"serve\"]",
      "env = { MUGGLE_MCP_HOST = \"mistral-vibe\" }",
    ].join("\n"));
  });

  it("prints a keyed TOML harness's server table", () => {
    expect(renderHostConfigSnippet("grok-build")).toBe([
      "[mcp_servers.muggle]",
      "command = \"muggle\"",
      "args = [\"serve\"]",
      "env = { MUGGLE_MCP_HOST = \"grok-build\" }",
    ].join("\n"));
  });
});

describe("AGENTS_MD_WORKS_BLOCK", () => {
  it("is delimited so it can be found and replaced", () => {
    expect(AGENTS_MD_WORKS_BLOCK.startsWith(AGENTS_MD_BLOCK_START)).toBe(true);
    expect(AGENTS_MD_WORKS_BLOCK.endsWith(AGENTS_MD_BLOCK_END)).toBe(true);
  });
});
