import path from "path";
import { describe, expect, it } from "vitest";

import { detectMcpHost, MCP_HOST_ENV_VAR } from "../shared/host_detection.js";
import { HOST_CATALOG } from "../shared/hosts/constants.js";
import {
  detectInstalledHosts,
  findHostEntry,
  resolveHostConfigBase,
  resolveHostConfigPath,
  resolveHostTier,
} from "../shared/hosts/host-catalog.js";
import { HostConfigBase, HostId, HostTier, ToolsDelivery } from "../shared/hosts/types.js";
import type { IHostPathEnvironment } from "../shared/hosts/types.js";

const linuxEnvironment: IHostPathEnvironment = { homeDirectory: "/home/u", platform: "linux", env: {} };
const macEnvironment: IHostPathEnvironment = { homeDirectory: "/Users/u", platform: "darwin", env: {} };
const windowsEnvironment: IHostPathEnvironment = {
  homeDirectory: "C:\\Users\\u",
  platform: "win32",
  env: { APPDATA: "C:\\Users\\u\\AppData\\Roaming" },
};

describe("HOST_CATALOG", () => {
  it("lists every host id except Unknown exactly once", () => {
    const catalogIds = HOST_CATALOG.map((entry) => entry.id);
    expect(new Set(catalogIds).size).toBe(catalogIds.length);
    expect([...catalogIds].sort()).toEqual(Object.values(HostId).filter((hostId) => hostId !== HostId.Unknown).sort());
  });

  it("gives every config-file host a config file and every plugin host an install hint", () => {
    for (const entry of HOST_CATALOG) {
      if (entry.toolsDelivery === ToolsDelivery.ConfigFile) expect(entry.configFile, entry.id).toBeDefined();
      if (entry.toolsDelivery === ToolsDelivery.Plugin) expect(entry.pluginInstallHint, entry.id).toBeTruthy();
    }
  });

  it("is the list of hosts a config may stamp", () => {
    for (const entry of HOST_CATALOG) {
      expect(detectMcpHost({ [MCP_HOST_ENV_VAR]: entry.id })).toBe(entry.id);
    }
  });
});

describe("resolveHostTier", () => {
  it("derives Full, Guided and Tools-first from delivery", () => {
    expect(resolveHostTier(findHostEntry(HostId.ClaudeCode)!)).toBe(HostTier.Full);
    expect(resolveHostTier(findHostEntry(HostId.Cursor)!)).toBe(HostTier.Guided);
    expect(resolveHostTier(findHostEntry(HostId.Windsurf)!)).toBe(HostTier.ToolsFirst);
  });
});

describe("resolveHostConfigBase", () => {
  it("resolves app data per platform", () => {
    expect(resolveHostConfigBase(HostConfigBase.AppData, windowsEnvironment)).toBe("C:\\Users\\u\\AppData\\Roaming");
    expect(resolveHostConfigBase(HostConfigBase.AppData, macEnvironment)).toBe(path.join("/Users/u", "Library", "Application Support"));
    expect(resolveHostConfigBase(HostConfigBase.AppData, linuxEnvironment)).toBe(path.join("/home/u", ".config"));
  });

  it("puts VS Code's user directory under app data", () => {
    expect(resolveHostConfigBase(HostConfigBase.VsCodeUser, windowsEnvironment)).toBe(path.join("C:\\Users\\u\\AppData\\Roaming", "Code", "User"));
  });

  it("honours XDG_CONFIG_HOME", () => {
    const xdgEnvironment = { ...linuxEnvironment, env: { XDG_CONFIG_HOME: "/xdg" } };
    expect(resolveHostConfigPath(findHostEntry(HostId.OpenCode)!, xdgEnvironment)).toBe(path.join("/xdg", "opencode", "opencode.json"));
  });

  it("puts Mistral Vibe's config under VIBE_HOME, else ~/.vibe", () => {
    const vibeEntry = findHostEntry(HostId.MistralVibe)!;
    expect(resolveHostConfigPath(vibeEntry, linuxEnvironment)).toBe(path.join("/home/u", ".vibe", "config.toml"));
    expect(resolveHostConfigPath(vibeEntry, { ...linuxEnvironment, env: { VIBE_HOME: "/vibe" } })).toBe(path.join("/vibe", "config.toml"));
  });

  it("puts Grok Build's config under GROK_HOME, else ~/.grok", () => {
    const grokEntry = findHostEntry(HostId.GrokBuild)!;
    expect(resolveHostConfigPath(grokEntry, linuxEnvironment)).toBe(path.join("/home/u", ".grok", "config.toml"));
    expect(resolveHostConfigPath(grokEntry, { ...linuxEnvironment, env: { GROK_HOME: "/grok" } })).toBe(path.join("/grok", "config.toml"));
  });

  it("has no config path for plugin-delivered hosts", () => {
    expect(resolveHostConfigPath(findHostEntry(HostId.Codex)!, linuxEnvironment)).toBeUndefined();
  });
});

describe("detectInstalledHosts", () => {
  it("returns the hosts whose detection directory exists", () => {
    const presentDirectories = new Set([path.join("/home/u", ".cursor"), path.join("/home/u", ".gemini")]);
    const detectedIds = detectInstalledHosts(linuxEnvironment, (candidate) => presentDirectories.has(candidate)).map((entry) => entry.id);
    expect(detectedIds).toEqual([HostId.Cursor, HostId.GeminiCli]);
  });

  it("detects Mistral Vibe at VIBE_HOME", () => {
    const vibeHomeEnvironment = { ...linuxEnvironment, env: { VIBE_HOME: "/vibe" } };
    const detectedIds = detectInstalledHosts(vibeHomeEnvironment, (candidate) => candidate === path.join("/vibe")).map((entry) => entry.id);
    expect(detectedIds).toEqual([HostId.MistralVibe]);
  });

  it("detects Grok Build at GROK_HOME", () => {
    const grokHomeEnvironment = { ...linuxEnvironment, env: { GROK_HOME: "/grok" } };
    const detectedIds = detectInstalledHosts(grokHomeEnvironment, (candidate) => candidate === path.join("/grok")).map((entry) => entry.id);
    expect(detectedIds).toEqual([HostId.GrokBuild]);
  });

  it("leaves a legacy-only DeepSeek-TUI home undetected so Works never shadows its ~/.deepseek servers", () => {
    const legacyOnlyDirectories = new Set([path.join("/home/u", ".deepseek")]);
    const detectedIds = detectInstalledHosts(linuxEnvironment, (candidate) => legacyOnlyDirectories.has(candidate)).map((entry) => entry.id);
    expect(detectedIds).not.toContain(HostId.Codewhale);
  });
});
