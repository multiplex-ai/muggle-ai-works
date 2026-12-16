import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";

import { MUGGLE_SERVER_NAME, UNPARSEABLE_JSON_CONFIG_DETAIL } from "./constants.js";
import { buildMuggleServerCommand, resolveHostConfigPath } from "./host-catalog.js";
import { planTomlServerInstall, planTomlServerUninstall, resolveTomlServersLayout } from "./host-config-toml.js";
import { ConfigFormat, HostConfigChange, ServerEntryShape, ToolsDelivery } from "./types.js";
import type {
  IHostCatalogEntry,
  IHostConfigFile,
  IHostConfigInstallPlan,
  IHostConfigResult,
  IHostPathEnvironment,
  IMuggleServerCommand,
  ITomlConfigEdit,
} from "./types.js";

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
    case ServerEntryShape.NamedStdioTable:
      return { name: MUGGLE_SERVER_NAME, transport: "stdio", command: serverCommand.command, args: args, env: env };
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

function writeConfigText (configPath: string, configText: string): void {
  mkdirSync(path.dirname(configPath), { recursive: true });
  writeFileSync(configPath, configText, "utf-8");
}

function formatJsonConfig (config: JsonObject): string {
  return `${JSON.stringify(config, null, 2)}\n`;
}

function writeHostConfig (configPath: string, config: JsonObject): void {
  writeConfigText(configPath, formatJsonConfig(config));
}

function applyTomlConfigEdit (entry: IHostCatalogEntry, configPath: string, tomlEdit: ITomlConfigEdit): IHostConfigResult {
  if (tomlEdit.nextConfigText !== undefined) writeConfigText(configPath, tomlEdit.nextConfigText);
  return { hostId: entry.id, configPath: configPath, change: tomlEdit.change, detail: tomlEdit.detail };
}

function readConfigText (configPath: string): string | undefined {
  return existsSync(configPath) ? readFileSync(configPath, "utf-8") : undefined;
}

function planTomlHostConfigInstall (entry: IHostCatalogEntry, configFile: IHostConfigFile, configPath: string): IHostConfigInstallPlan {
  const desiredTable = buildServerEntry(configFile.entryShape, buildMuggleServerCommand(entry.id));
  const layout = resolveTomlServersLayout(configFile.entryShape);
  const tomlEdit = planTomlServerInstall(readConfigText(configPath), configFile.serversKey, layout, desiredTable);
  return {
    outcome: { hostId: entry.id, configPath: configPath, change: tomlEdit.change, detail: tomlEdit.detail },
    nextConfigText: tomlEdit.nextConfigText,
  };
}

function planHostConfigInstall (entry: IHostCatalogEntry, pathEnvironment: IHostPathEnvironment): IHostConfigInstallPlan {
  const configPath = resolveHostConfigPath(entry, pathEnvironment);
  if (entry.toolsDelivery === ToolsDelivery.Plugin || !entry.configFile || !configPath) {
    return { outcome: { hostId: entry.id, change: HostConfigChange.SkippedPluginDelivered, detail: entry.pluginInstallHint } };
  }
  if (entry.configFile.format === ConfigFormat.Toml) return planTomlHostConfigInstall(entry, entry.configFile, configPath);

  const readConfig = readHostConfig(configPath);
  const config = readConfig.isMissing ? {} : readConfig.config;
  const servers = config ? (config[entry.configFile.serversKey] ?? {}) : undefined;
  if (!config || !isJsonObject(servers)) {
    return {
      outcome: { hostId: entry.id, configPath: configPath, change: HostConfigChange.SkippedInvalidConfig, detail: UNPARSEABLE_JSON_CONFIG_DETAIL },
    };
  }

  const desiredEntry = buildServerEntry(entry.configFile.entryShape, buildMuggleServerCommand(entry.id));
  const existingEntry = servers[MUGGLE_SERVER_NAME];
  if (JSON.stringify(existingEntry) === JSON.stringify(desiredEntry)) {
    return { outcome: { hostId: entry.id, configPath: configPath, change: HostConfigChange.Unchanged } };
  }

  const nextConfig = {
    ...config,
    [entry.configFile.serversKey]: { ...servers, [MUGGLE_SERVER_NAME]: desiredEntry },
  };
  return {
    outcome: {
      hostId: entry.id,
      configPath: configPath,
      change: existingEntry === undefined ? HostConfigChange.Added : HostConfigChange.Updated,
    },
    nextConfigText: formatJsonConfig(nextConfig),
  };
}

/**
 * What registering Works in one harness would change, without writing anything.
 * @returns The result an install would report now; `Unchanged` when Works is already registered.
 */
export function previewHostConfigInstall (entry: IHostCatalogEntry, pathEnvironment: IHostPathEnvironment): IHostConfigResult {
  return planHostConfigInstall(entry, pathEnvironment).outcome;
}

/**
 * Register Works' tool server in one harness's config, keeping every other entry the user has.
 * Re-running with the same catalog changes nothing.
 */
export function installHostConfig (entry: IHostCatalogEntry, pathEnvironment: IHostPathEnvironment): IHostConfigResult {
  const installPlan = planHostConfigInstall(entry, pathEnvironment);
  if (installPlan.nextConfigText !== undefined && installPlan.outcome.configPath) {
    writeConfigText(installPlan.outcome.configPath, installPlan.nextConfigText);
  }
  return installPlan.outcome;
}

/** Remove Works' tool server entry from one harness's config, and nothing else. */
export function uninstallHostConfig (entry: IHostCatalogEntry, pathEnvironment: IHostPathEnvironment): IHostConfigResult {
  const configPath = resolveHostConfigPath(entry, pathEnvironment);
  if (entry.toolsDelivery === ToolsDelivery.Plugin || !entry.configFile || !configPath) {
    return { hostId: entry.id, change: HostConfigChange.SkippedPluginDelivered, detail: entry.pluginInstallHint };
  }
  if (entry.configFile.format === ConfigFormat.Toml) {
    const layout = resolveTomlServersLayout(entry.configFile.entryShape);
    return applyTomlConfigEdit(entry, configPath, planTomlServerUninstall(readConfigText(configPath), entry.configFile.serversKey, layout));
  }

  const readConfig = readHostConfig(configPath);
  if (readConfig.isMissing) {
    return { hostId: entry.id, configPath: configPath, change: HostConfigChange.Absent };
  }
  const servers = readConfig.config?.[entry.configFile.serversKey];
  if (!readConfig.config || (servers !== undefined && !isJsonObject(servers))) {
    return { hostId: entry.id, configPath: configPath, change: HostConfigChange.SkippedInvalidConfig, detail: UNPARSEABLE_JSON_CONFIG_DETAIL };
  }
  if (!isJsonObject(servers) || !(MUGGLE_SERVER_NAME in servers)) {
    return { hostId: entry.id, configPath: configPath, change: HostConfigChange.Absent };
  }

  const remainingServers = Object.fromEntries(Object.entries(servers).filter(([serverName]) => serverName !== MUGGLE_SERVER_NAME));
  writeHostConfig(configPath, { ...readConfig.config, [entry.configFile.serversKey]: remainingServers });
  return { hostId: entry.id, configPath: configPath, change: HostConfigChange.Removed };
}
