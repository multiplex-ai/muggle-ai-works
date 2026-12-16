import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { findHostEntry, resolveHostConfigPath } from "../shared/hosts/host-catalog.js";
import { buildServerEntry, installHostConfig, previewHostConfigInstall, uninstallHostConfig } from "../shared/hosts/host-config-writer.js";
import { HostConfigChange, HostId, ServerEntryShape } from "../shared/hosts/types.js";
import type { IHostCatalogEntry, IHostPathEnvironment } from "../shared/hosts/types.js";

let pathEnvironment: IHostPathEnvironment;
const cursorEntry = (): IHostCatalogEntry => findHostEntry(HostId.Cursor)!;
const cursorConfigPath = (): string => resolveHostConfigPath(cursorEntry(), pathEnvironment)!;
const readJson = (filePath: string): Record<string, Record<string, unknown>> => JSON.parse(readFileSync(filePath, "utf-8"));

beforeEach(() => {
  pathEnvironment = { homeDirectory: mkdtempSync(path.join(tmpdir(), "muggle-hosts-")), platform: "linux", env: {} };
});

afterEach(() => {
  rmSync(pathEnvironment.homeDirectory, { recursive: true, force: true });
});

describe("buildServerEntry", () => {
  const serverCommand = { command: "muggle", args: ["serve"], env: { MUGGLE_MCP_HOST: "x" } };

  it.each([
    [ServerEntryShape.CommandArgs, { command: "muggle", args: ["serve"], env: { MUGGLE_MCP_HOST: "x" } }],
    [ServerEntryShape.TypedStdio, { type: "stdio", command: "muggle", args: ["serve"], env: { MUGGLE_MCP_HOST: "x" } }],
    [ServerEntryShape.TypedLocalWithTools, { type: "local", command: "muggle", args: ["serve"], env: { MUGGLE_MCP_HOST: "x" }, tools: ["*"] }],
    [ServerEntryShape.CommandArray, { type: "local", command: ["muggle", "serve"], environment: { MUGGLE_MCP_HOST: "x" }, enabled: true }],
    [ServerEntryShape.NamedStdioTable, { name: "muggle", transport: "stdio", command: "muggle", args: ["serve"], env: { MUGGLE_MCP_HOST: "x" } }],
  ])("builds the %s shape", (shape, expectedEntry) => {
    expect(buildServerEntry(shape, serverCommand)).toEqual(expectedEntry);
  });
});

describe("installHostConfig", () => {
  it("creates the config with Works' entry stamped with the host id", () => {
    expect(installHostConfig(cursorEntry(), pathEnvironment).change).toBe(HostConfigChange.Added);
    expect(readJson(cursorConfigPath()).mcpServers.muggle).toEqual({ command: "muggle", args: ["serve"], env: { MUGGLE_MCP_HOST: "cursor" } });
  });

  it("keeps the user's other servers and top-level keys", () => {
    mkdirSync(path.dirname(cursorConfigPath()), { recursive: true });
    writeFileSync(cursorConfigPath(), JSON.stringify({ theme: "dark", mcpServers: { other: { command: "x" } } }));
    installHostConfig(cursorEntry(), pathEnvironment);
    const config = readJson(cursorConfigPath());
    expect(config.theme).toBe("dark");
    expect(config.mcpServers.other).toEqual({ command: "x" });
    expect(config.mcpServers.muggle).toBeDefined();
  });

  it("changes nothing on a second run", () => {
    installHostConfig(cursorEntry(), pathEnvironment);
    const firstWrite = readFileSync(cursorConfigPath(), "utf-8");
    expect(installHostConfig(cursorEntry(), pathEnvironment).change).toBe(HostConfigChange.Unchanged);
    expect(readFileSync(cursorConfigPath(), "utf-8")).toBe(firstWrite);
  });

  it("updates a stale Works entry", () => {
    mkdirSync(path.dirname(cursorConfigPath()), { recursive: true });
    writeFileSync(cursorConfigPath(), JSON.stringify({ mcpServers: { muggle: { command: "muggle", args: ["serve"] } } }));
    expect(installHostConfig(cursorEntry(), pathEnvironment).change).toBe(HostConfigChange.Updated);
  });

  it.each([["comments", "{ // mine\n \"mcpServers\": {} }"], ["an array", "[]"], ["a non-object servers key", "{ \"mcpServers\": [] }"]])(
    "leaves a config with %s untouched",
    (_label, configText) => {
      mkdirSync(path.dirname(cursorConfigPath()), { recursive: true });
      writeFileSync(cursorConfigPath(), configText);
      expect(installHostConfig(cursorEntry(), pathEnvironment).change).toBe(HostConfigChange.SkippedInvalidConfig);
      expect(readFileSync(cursorConfigPath(), "utf-8")).toBe(configText);
    },
  );

  it("writes nothing for a host that takes Works through its plugin system", () => {
    const codexResult = installHostConfig(findHostEntry(HostId.Codex)!, pathEnvironment);
    expect(codexResult.change).toBe(HostConfigChange.SkippedPluginDelivered);
    expect(codexResult.detail).toContain("codex plugin");
    expect(existsSync(path.join(pathEnvironment.homeDirectory, ".codex"))).toBe(false);
  });

  it("writes OpenCode's own key and shape", () => {
    const openCodeEntry = findHostEntry(HostId.OpenCode)!;
    installHostConfig(openCodeEntry, pathEnvironment);
    expect(readJson(resolveHostConfigPath(openCodeEntry, pathEnvironment)!).mcp.muggle).toEqual({
      type: "local",
      command: ["muggle", "serve"],
      environment: { MUGGLE_MCP_HOST: "opencode" },
      enabled: true,
    });
  });

  it("writes Codewhale's entry under its own servers key", () => {
    const codewhaleEntry = findHostEntry(HostId.Codewhale)!;
    installHostConfig(codewhaleEntry, pathEnvironment);
    const codewhaleConfig = readJson(path.join(pathEnvironment.homeDirectory, ".codewhale", "mcp.json"));
    expect(codewhaleConfig.servers.muggle).toEqual({
      command: "muggle",
      args: ["serve"],
      env: { MUGGLE_MCP_HOST: "codewhale" },
    });
    expect(codewhaleConfig.mcpServers).toBeUndefined();
  });

  it.each([
    { hostId: HostId.QwenCode, configSegments: [".qwen", "settings.json"] },
    { hostId: HostId.KimiCode, configSegments: [".kimi-code", "mcp.json"] },
  ])("writes $hostId's entry under mcpServers at its documented path", ({ hostId, configSegments }) => {
    installHostConfig(findHostEntry(hostId)!, pathEnvironment);
    const hostConfig = readJson(path.join(pathEnvironment.homeDirectory, ...configSegments));
    expect(hostConfig.mcpServers.muggle).toEqual({
      command: "muggle",
      args: ["serve"],
      env: { MUGGLE_MCP_HOST: hostId },
    });
  });
});

describe("previewHostConfigInstall", () => {
  it("reports what an install would add without writing the config", () => {
    expect(previewHostConfigInstall(cursorEntry(), pathEnvironment).change).toBe(HostConfigChange.Added);
    expect(existsSync(cursorConfigPath())).toBe(false);
  });

  it("reports an outdated entry as an update and leaves the file as it was", () => {
    mkdirSync(path.dirname(cursorConfigPath()), { recursive: true });
    const outdatedConfig = JSON.stringify({ mcpServers: { muggle: { command: "npx" } } });
    writeFileSync(cursorConfigPath(), outdatedConfig);
    expect(previewHostConfigInstall(cursorEntry(), pathEnvironment).change).toBe(HostConfigChange.Updated);
    expect(readFileSync(cursorConfigPath(), "utf-8")).toBe(outdatedConfig);
  });

  it("reports an installed harness as unchanged", () => {
    installHostConfig(cursorEntry(), pathEnvironment);
    expect(previewHostConfigInstall(cursorEntry(), pathEnvironment).change).toBe(HostConfigChange.Unchanged);
  });

  it("previews a TOML harness without writing it", () => {
    const vibeEntry = findHostEntry(HostId.MistralVibe)!;
    expect(previewHostConfigInstall(vibeEntry, pathEnvironment).change).toBe(HostConfigChange.Added);
    expect(existsSync(resolveHostConfigPath(vibeEntry, pathEnvironment)!)).toBe(false);
    installHostConfig(vibeEntry, pathEnvironment);
    expect(previewHostConfigInstall(vibeEntry, pathEnvironment).change).toBe(HostConfigChange.Unchanged);
  });
});

describe("uninstallHostConfig", () => {
  it("removes only Works' entry", () => {
    mkdirSync(path.dirname(cursorConfigPath()), { recursive: true });
    writeFileSync(cursorConfigPath(), JSON.stringify({ mcpServers: { other: { command: "x" } } }));
    installHostConfig(cursorEntry(), pathEnvironment);
    expect(uninstallHostConfig(cursorEntry(), pathEnvironment).change).toBe(HostConfigChange.Removed);
    expect(readJson(cursorConfigPath()).mcpServers).toEqual({ other: { command: "x" } });
  });

  it("reports a missing config or entry as absent without writing", () => {
    expect(uninstallHostConfig(cursorEntry(), pathEnvironment).change).toBe(HostConfigChange.Absent);
    expect(existsSync(cursorConfigPath())).toBe(false);
    mkdirSync(path.dirname(cursorConfigPath()), { recursive: true });
    writeFileSync(cursorConfigPath(), "{}");
    expect(uninstallHostConfig(cursorEntry(), pathEnvironment).change).toBe(HostConfigChange.Absent);
    expect(readFileSync(cursorConfigPath(), "utf-8")).toBe("{}");
  });
});

describe("Mistral Vibe TOML config", () => {
  const vibeEntry = (): IHostCatalogEntry => findHostEntry(HostId.MistralVibe)!;
  const vibeConfigPath = (): string => resolveHostConfigPath(vibeEntry(), pathEnvironment)!;
  const writeVibeConfig = (configText: string): void => {
    mkdirSync(path.dirname(vibeConfigPath()), { recursive: true });
    writeFileSync(vibeConfigPath(), configText);
  };
  const readVibeConfig = (): string => readFileSync(vibeConfigPath(), "utf-8");
  const worksTable = [
    "[[mcp_servers]]",
    "name = \"muggle\"",
    "transport = \"stdio\"",
    "command = \"muggle\"",
    "args = [\"serve\"]",
    "env = { MUGGLE_MCP_HOST = \"mistral-vibe\" }",
    "",
  ].join("\n");
  const foreignConfig = [
    "# My Vibe settings",
    "active_model = \"devstral\"  # keep this",
    "",
    "[[mcp_servers]]",
    "name = \"foreign-server\"",
    "transport = \"stdio\"",
    "command = \"foreign\"",
    "",
    "[tools.bash]",
    "permission = \"ask\"",
    "",
  ].join("\n");

  it("creates the config holding only Works' table", () => {
    expect(installHostConfig(vibeEntry(), pathEnvironment).change).toBe(HostConfigChange.Added);
    expect(readVibeConfig()).toBe(worksTable);
  });

  it("appends Works' table and keeps every other byte, comments and other servers included", () => {
    writeVibeConfig(foreignConfig);
    expect(installHostConfig(vibeEntry(), pathEnvironment).change).toBe(HostConfigChange.Added);
    expect(readVibeConfig()).toBe(`${foreignConfig}\n${worksTable}`);
  });

  it("changes nothing on a second run", () => {
    writeVibeConfig(foreignConfig);
    installHostConfig(vibeEntry(), pathEnvironment);
    const firstWrite = readVibeConfig();
    expect(installHostConfig(vibeEntry(), pathEnvironment).change).toBe(HostConfigChange.Unchanged);
    expect(readVibeConfig()).toBe(firstWrite);
  });

  it("replaces a stale Works table in place, sub-tables included, and nothing around it", () => {
    const staleConfig = [
      "[[mcp_servers]]",
      "name = \"muggle\"",
      "command = \"old-muggle\"",
      "[mcp_servers.env]",
      "STALE = \"1\"",
      "",
      "# the foreign server",
      "[[mcp_servers]]",
      "name = \"foreign-server\"",
      "command = \"foreign\"",
      "",
    ].join("\n");
    writeVibeConfig(staleConfig);
    expect(installHostConfig(vibeEntry(), pathEnvironment).change).toBe(HostConfigChange.Updated);
    expect(readVibeConfig()).toBe(`${worksTable}\n# the foreign server\n[[mcp_servers]]\nname = "foreign-server"\ncommand = "foreign"\n`);
  });

  it("keeps CRLF line endings", () => {
    writeVibeConfig(foreignConfig.replace(/\n/g, "\r\n"));
    installHostConfig(vibeEntry(), pathEnvironment);
    expect(readVibeConfig()).toBe(`${foreignConfig}\n${worksTable}`.replace(/\n/g, "\r\n"));
  });

  it("does not read a header-like line inside a multi-line string as a table", () => {
    const multilineConfig = "notes = \"\"\"\n[[mcp_servers]]\nname = \"muggle\"\n\"\"\"\n";
    writeVibeConfig(multilineConfig);
    expect(installHostConfig(vibeEntry(), pathEnvironment).change).toBe(HostConfigChange.Added);
    expect(readVibeConfig()).toBe(`${multilineConfig}\n${worksTable}`);
  });

  it("uninstall removes only Works' table, restoring the original text", () => {
    writeVibeConfig(foreignConfig);
    installHostConfig(vibeEntry(), pathEnvironment);
    expect(uninstallHostConfig(vibeEntry(), pathEnvironment).change).toBe(HostConfigChange.Removed);
    expect(readVibeConfig()).toBe(foreignConfig);
    expect(uninstallHostConfig(vibeEntry(), pathEnvironment).change).toBe(HostConfigChange.Absent);
  });

  it.each([
    ["a syntax error", "active_model = = \"x\"\n"],
    ["servers in an inline array", "mcp_servers = [{ name = \"foreign-server\", command = \"foreign\" }]\n"],
    ["a non-array servers key", "mcp_servers = \"nope\"\n"],
  ])("leaves a config with %s untouched", (_label, configText) => {
    writeVibeConfig(configText);
    expect(installHostConfig(vibeEntry(), pathEnvironment).change).toBe(HostConfigChange.SkippedInvalidConfig);
    expect(uninstallHostConfig(vibeEntry(), pathEnvironment).change).toBe(HostConfigChange.SkippedInvalidConfig);
    expect(readVibeConfig()).toBe(configText);
  });

  it("honors VIBE_HOME", () => {
    const vibeHome = path.join(pathEnvironment.homeDirectory, "elsewhere");
    pathEnvironment = { ...pathEnvironment, env: { VIBE_HOME: vibeHome } };
    installHostConfig(vibeEntry(), pathEnvironment);
    expect(readFileSync(path.join(vibeHome, "config.toml"), "utf-8")).toBe(worksTable);
    expect(existsSync(path.join(pathEnvironment.homeDirectory, ".vibe"))).toBe(false);
  });
});
