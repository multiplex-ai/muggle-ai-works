import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";

import { MUGGLE_SERVER_NAME } from "./constants.js";
import { buildMuggleServerCommand, resolveHostConfigPath } from "./host-catalog.js";
import { HostConfigChange, ServerEntryShape, ToolsDelivery } from "./types.js";
import type { IHostCatalogEntry, IHostConfigResult, IHostPathEnvironment, IMuggleServerCommand } from "./types.js";

type JsonObject = Record<string, unknown>;

/**
 * Works' server entry in the shape a harness expects.
 *
 * Output shape: `ServerEntryShape.CommandArray` →
 * `{ type: "local", command: ["muggle", "serve"], environment: { MUGGLE_MCP_HOST: "opencode" }, enabled: true }`
 */
export function buildServerEntry (shape: ServerEntryShape, serverCommand: IMuggleServerCommand): JsonObject {
  const args = [...serverCommand.args];
  const env = { ...serverCommand.env };
  switch (shape) {
    case ServerEntryShape.CommandArgs:
      return { command: serverCommand.command, args: args, env: env };
    case ServerEntryShape.TypedStdio:
      return { type: "stdio", command: serverCommand.command, args: args, env: env };
    case ServerEntryShape.TypedLocalWithTools:
      return { type: "local", command: serverCommand.command, args: args, env: env, tools: ["*"] };
    case ServerEntryShape.CommandArray:
      return { type: "local", command: [serverCommand.command, ...args], environment: env, enabled: true };
  }
}

function isJsonObject (candidate: unknown): candidate is JsonObject {
  return typeof candidate === "object" && candidate !== null && !Array.isArray(candidate);
}

/** A harness config read from disk: missing, unparseable, or a JSON object. */
type ReadHostConfig = { isMissing: true; } | { isMissing: false; config?: JsonObject; };

function readHostConfig (configPath: string): ReadHostConfig {
  if (!existsSync(configPath)) return { isMissing: true };
  try {
    const parsed: unknown = JSON.parse(readFileSync(configPath, "utf-8"));
    return { isMissing: false, config: isJsonObject(parsed) ? parsed : undefined };
  } catch {
    return { isMissing: false, config: undefined };
  }
}

function writeHostConfig (configPath: string, config: JsonObject): void {
  mkdirSync(path.dirname(configPath), { recursive: true });
  writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf-8");
}

const UNPARSEABLE_CONFIG_DETAIL = "not plain JSON (comments or a syntax error); left untouched — add the entry from `muggle host print`";

/**
 * Register Works' tool server in one harness's config, keeping every other entry the user has.
 * Re-running with the same catalog changes nothing.
 */
export function installHostConfig (entry: IHostCatalogEntry, pathEnvironment: IHostPathEnvironment): IHostConfigResult {
  const configPath = resolveHostConfigPath(entry, pathEnvironment);
  if (entry.toolsDelivery === ToolsDelivery.Plugin || !entry.configFile || !configPath) {
    return { hostId: entry.id, change: HostConfigChange.SkippedPluginDelivered, detail: entry.pluginInstallHint };
  }

  const readConfig = readHostConfig(configPath);
  const config = readConfig.isMissing ? {} : readConfig.config;
  const servers = config ? (config[entry.configFile.serversKey] ?? {}) : undefined;
  if (!config || !isJsonObject(servers)) {
    return { hostId: entry.id, configPath: configPath, change: HostConfigChange.SkippedInvalidConfig, detail: UNPARSEABLE_CONFIG_DETAIL };
  }

  const desiredEntry = buildServerEntry(entry.configFile.entryShape, buildMuggleServerCommand(entry.id));
  const existingEntry = servers[MUGGLE_SERVER_NAME];
  if (JSON.stringify(existingEntry) === JSON.stringify(desiredEntry)) {
    return { hostId: entry.id, configPath: configPath, change: HostConfigChange.Unchanged };
  }

  writeHostConfig(configPath, {
    ...config,
    [entry.configFile.serversKey]: { ...servers, [MUGGLE_SERVER_NAME]: desiredEntry },
  });
  return {
    hostId: entry.id,
    configPath: configPath,
    change: existingEntry === undefined ? HostConfigChange.Added : HostConfigChange.Updated,
  };
}

/** Remove Works' tool server entry from one harness's config, and nothing else. */
export function uninstallHostConfig (entry: IHostCatalogEntry, pathEnvironment: IHostPathEnvironment): IHostConfigResult {
  const configPath = resolveHostConfigPath(entry, pathEnvironment);
  if (entry.toolsDelivery === ToolsDelivery.Plugin || !entry.configFile || !configPath) {
    return { hostId: entry.id, change: HostConfigChange.SkippedPluginDelivered, detail: entry.pluginInstallHint };
  }

  const readConfig = readHostConfig(configPath);
  if (readConfig.isMissing) {
    return { hostId: entry.id, configPath: configPath, change: HostConfigChange.Absent };
  }
  const servers = readConfig.config?.[entry.configFile.serversKey];
  if (!readConfig.config || (servers !== undefined && !isJsonObject(servers))) {
    return { hostId: entry.id, configPath: configPath, change: HostConfigChange.SkippedInvalidConfig, detail: UNPARSEABLE_CONFIG_DETAIL };
  }
  if (!isJsonObject(servers) || !(MUGGLE_SERVER_NAME in servers)) {
    return { hostId: entry.id, configPath: configPath, change: HostConfigChange.Absent };
  }

  const remainingServers = Object.fromEntries(Object.entries(servers).filter(([serverName]) => serverName !== MUGGLE_SERVER_NAME));
  writeHostConfig(configPath, { ...readConfig.config, [entry.configFile.serversKey]: remainingServers });
  return { hostId: entry.id, configPath: configPath, change: HostConfigChange.Removed };
}
