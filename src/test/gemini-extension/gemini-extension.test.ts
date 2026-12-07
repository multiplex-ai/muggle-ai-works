import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const fromRoot = (relativePath: string): string =>
  fileURLToPath(new URL(`../../../${relativePath}`, import.meta.url));

const readJson = <T>(relativePath: string): T => JSON.parse(readFileSync(fromRoot(relativePath), "utf-8")) as T;

interface McpServerLaunch {
  command: string;
  args: string[];
}

interface GeminiExtensionManifest {
  name: string;
  version: string;
  description: string;
  contextFileName: string;
  mcpServers: Record<string, McpServerLaunch>;
}

// Fields of gemini-extension.json per geminicli.com/docs/extensions/reference.
// Gemini CLI ignores unknown fields, so a misspelt one installs "fine" and does nothing.
const GEMINI_EXTENSION_PROPERTIES = [
  "contextFileName",
  "description",
  "excludeTools",
  "mcpServers",
  "migratedTo",
  "name",
  "plan",
  "settings",
  "themes",
  "version",
];
const GEMINI_EXTENSION_NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

describe("gemini-extension.json installs Muggle Works as a Gemini CLI extension", () => {
  const extension = readJson<GeminiExtensionManifest>("gemini-extension.json");
  const packageJson = readJson<{ version: string; description: string }>("package.json");

  it("uses only fields the extension reference defines", () => {
    expect(Object.keys(extension).filter((key) => !GEMINI_EXTENSION_PROPERTIES.includes(key))).toEqual([]);
  });

  // Gemini CLI installs an extension into a directory named after it.
  it("has a lowercase, dash-separated name", () => {
    expect(extension.name).toMatch(GEMINI_EXTENSION_NAME_PATTERN);
  });

  it("carries the package.json version and description", () => {
    expect(extension.version).toBe(packageJson.version);
    expect(extension.description).toBe(packageJson.description);
  });

  it("loads a context file that exists at the repository root", () => {
    expect(existsSync(fromRoot(extension.contextFileName))).toBe(true);
  });

  it("launches the MCP server the way the plugin does", () => {
    const pluginMcpServers = readJson<{ mcpServers: Record<string, McpServerLaunch> }>("plugin/.mcp.json").mcpServers;

    expect(extension.mcpServers).toEqual(pluginMcpServers);
  });

  it("is kept in version sync on every release", () => {
    const syncVersionsScript = readFileSync(fromRoot("scripts/sync-versions.mjs"), "utf-8");

    expect(syncVersionsScript).toContain('join(repositoryRootPath, "gemini-extension.json")');
  });
});
