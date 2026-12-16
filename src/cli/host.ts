/**
 * `muggle host` CLI handlers: list the coding harnesses Works supports, register Works' tool server in
 * them, remove it, and print the config for any other MCP client.
 */

import { HOST_CATALOG, MUGGLE_SERVER_ARGS, MUGGLE_SERVER_COMMAND, MUGGLE_SERVER_NAME } from "../../packages/mcps/src/shared/hosts/constants.js";
import { installHostConfig, uninstallHostConfig, buildServerEntry } from "../../packages/mcps/src/shared/hosts/host-config-writer.js";
import {
  buildMuggleServerCommand,
  currentHostPathEnvironment,
  detectInstalledHosts,
  findHostEntry,
  resolveHostConfigPath,
  resolveHostTier,
} from "../../packages/mcps/src/shared/hosts/host-catalog.js";
import { renderTomlServerTable, resolveTomlServersLayout } from "../../packages/mcps/src/shared/hosts/host-config-toml.js";
import { ConfigFormat, ServerEntryShape } from "../../packages/mcps/src/shared/hosts/types.js";
import type { IHostCatalogEntry, IHostConfigResult, IHostPathEnvironment } from "../../packages/mcps/src/shared/hosts/types.js";
import { AGENTS_MD_WORKS_BLOCK, HOST_CONFIG_CHANGE_LABELS, NO_HOST_DETECTED_MESSAGE } from "./host-constants.js";
import type { IHostConfigFlags, IHostListFlags, IHostListing, IHostPrintFlags } from "./host-types.js";

/**
 * Resolve catalog entries from `--host` values.
 * @throws Error naming the valid ids when a value is not in the catalog.
 */
export function resolveRequestedHosts (requestedHostIds: readonly string[]): IHostCatalogEntry[] {
  return requestedHostIds.map((requestedHostId) => {
    const entry = findHostEntry(requestedHostId.trim().toLowerCase());
    if (!entry) {
      const validHostIds = HOST_CATALOG.map((catalogEntry) => catalogEntry.id).join(", ");
      throw new Error(`Unknown host "${requestedHostId}". Supported: ${validHostIds}. Any other MCP client: muggle host print`);
    }
    return entry;
  });
}

/**
 * Every catalog harness with its tier, whether it is installed here, and where Works' config goes.
 *
 * Output shape: `[{ id: "cursor", displayName: "Cursor", tier: "guided", isDetected: true, toolsDelivery: "config-file", configPath: "/home/me/.cursor/mcp.json" }]`
 */
export function listHosts (pathEnvironment: IHostPathEnvironment, isPresent?: (absolutePath: string) => boolean): IHostListing[] {
  const detectedHostIds = new Set(detectInstalledHosts(pathEnvironment, isPresent).map((entry) => entry.id));
  return HOST_CATALOG.map((entry) => ({
    id: entry.id,
    displayName: entry.displayName,
    tier: resolveHostTier(entry),
    isDetected: detectedHostIds.has(entry.id),
    toolsDelivery: entry.toolsDelivery,
    configPath: resolveHostConfigPath(entry, pathEnvironment),
    pluginInstallHint: entry.pluginInstallHint,
  }));
}

/**
 * Register Works in the named harnesses, or in every harness detected on this machine when none is named.
 * @returns One result per harness acted on; empty when nothing was named and nothing was detected.
 */
export function installHosts (requestedHostIds: readonly string[], pathEnvironment: IHostPathEnvironment): IHostConfigResult[] {
  const targetEntries = requestedHostIds.length > 0
    ? resolveRequestedHosts(requestedHostIds)
    : detectInstalledHosts(pathEnvironment);
  return targetEntries.map((entry) => installHostConfig(entry, pathEnvironment));
}

/** Remove Works from the named harnesses, or from every catalog harness whose config Works writes when none is named. */
export function uninstallHosts (requestedHostIds: readonly string[], pathEnvironment: IHostPathEnvironment): IHostConfigResult[] {
  const targetEntries = requestedHostIds.length > 0
    ? resolveRequestedHosts(requestedHostIds)
    : HOST_CATALOG.filter((entry) => entry.configFile !== undefined);
  return targetEntries.map((entry) => uninstallHostConfig(entry, pathEnvironment));
}

/**
 * The config a user pastes into a harness: the named one's own shape and format, or the generic MCP client form.
 *
 * Output shape: `{ "mcpServers": { "muggle": { "command": "muggle", "args": ["serve"], "env": {} } } }`
 */
export function renderHostConfigSnippet (requestedHostId: string | undefined): string {
  const entry = requestedHostId ? resolveRequestedHosts([requestedHostId])[0] : undefined;
  const serverCommand = entry
    ? buildMuggleServerCommand(entry.id)
    : { command: MUGGLE_SERVER_COMMAND, args: MUGGLE_SERVER_ARGS, env: {} };
  const serversKey = entry?.configFile?.serversKey ?? "mcpServers";
  const entryShape = entry?.configFile?.entryShape ?? ServerEntryShape.CommandArgs;
  const serverEntry = buildServerEntry(entryShape, serverCommand);
  if (entry?.configFile?.format === ConfigFormat.Toml) {
    return renderTomlServerTable(serversKey, resolveTomlServersLayout(entryShape), MUGGLE_SERVER_NAME, serverEntry).trimEnd();
  }
  return JSON.stringify({ [serversKey]: { [MUGGLE_SERVER_NAME]: serverEntry } }, null, 2);
}

/**
 * One result as a report line.
 *
 * Output shape: `  Cursor: added — /home/me/.cursor/mcp.json`
 */
export function formatHostConfigResult (result: IHostConfigResult): string {
  const displayName = findHostEntry(result.hostId)?.displayName ?? result.hostId;
  const location = result.configPath ? ` — ${result.configPath}` : "";
  const detail = result.detail ? ` (${result.detail})` : "";
  return `  ${displayName}: ${HOST_CONFIG_CHANGE_LABELS[result.change]}${location}${detail}`;
}

function writeHostConfigResults (results: IHostConfigResult[], isJson: boolean | undefined): void {
  if (isJson) {
    process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
    return;
  }
  process.stdout.write(`${results.map(formatHostConfigResult).join("\n")}\n`);
}

function runHostCommand (action: () => void): void {
  try {
    action();
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

/** `muggle host list` */
export function hostListCommand (flags: IHostListFlags): void {
  const listings = listHosts(currentHostPathEnvironment());
  if (flags.json) {
    process.stdout.write(`${JSON.stringify(listings, null, 2)}\n`);
    return;
  }
  const lines = listings.map((listing) => {
    const installedMark = listing.isDetected ? "detected" : "not found";
    const target = listing.configPath ?? listing.pluginInstallHint ?? "";
    return `  ${listing.id.padEnd(15)} ${listing.displayName.padEnd(26)} ${listing.tier.padEnd(12)} ${installedMark.padEnd(10)} ${target}`;
  });
  process.stdout.write(`${lines.join("\n")}\n`);
}

/** `muggle host install` */
export function hostInstallCommand (flags: IHostConfigFlags): void {
  runHostCommand(() => {
    const results = installHosts(flags.host ?? [], currentHostPathEnvironment());
    if (results.length === 0 && !flags.json) {
      process.stdout.write(`${NO_HOST_DETECTED_MESSAGE}\n`);
      return;
    }
    writeHostConfigResults(results, flags.json);
  });
}

/** `muggle host uninstall` */
export function hostUninstallCommand (flags: IHostConfigFlags): void {
  runHostCommand(() => {
    writeHostConfigResults(uninstallHosts(flags.host ?? [], currentHostPathEnvironment()), flags.json);
  });
}

/** `muggle host print` */
export function hostPrintCommand (flags: IHostPrintFlags): void {
  runHostCommand(() => {
    const entry = flags.host ? resolveRequestedHosts([flags.host])[0] : undefined;
    const configPath = entry ? resolveHostConfigPath(entry, currentHostPathEnvironment()) : undefined;
    const heading = configPath
      ? `Add to ${configPath}:`
      : entry?.pluginInstallHint ?? "Add to your MCP client's server config:";
    process.stdout.write(`${heading}\n\n${renderHostConfigSnippet(flags.host)}\n\nAdd to your repository's AGENTS.md:\n\n${AGENTS_MD_WORKS_BLOCK}\n`);
  });
}
