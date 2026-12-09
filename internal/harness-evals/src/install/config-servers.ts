import { parse as parseToml } from "smol-toml";

import { renderTomlServerTable } from "../../../../packages/mcps/src/shared/hosts/host-config-toml.js";
import { buildServerEntry } from "../../../../packages/mcps/src/shared/hosts/host-config-writer.js";
import { ConfigFormat } from "../../../../packages/mcps/src/shared/hosts/types.js";
import type { IHostConfigFile } from "../../../../packages/mcps/src/shared/hosts/types.js";
import { LISTED_SERVER_PLACEHOLDER } from "../constants.js";
import { FOREIGN_SERVER_COMMAND, FOREIGN_SERVER_NAME, SEEDED_TOML_COMMENT } from "./constants.js";

type ServerEntriesByName = Map<string, unknown>;

function isPlainObject (candidate: unknown): candidate is Record<string, unknown> {
  return typeof candidate === "object" && candidate !== null && !Array.isArray(candidate);
}

/**
 * A config holding only the foreign server, in the harness's own format and entry shape, so the harness accepts
 * it before Works touches it.
 */
export function renderSeedConfig (configFile: IHostConfigFile): string {
  const foreignEntry = buildServerEntry(configFile.entryShape, FOREIGN_SERVER_COMMAND);
  if (configFile.format === ConfigFormat.Toml) {
    const foreignTable = renderTomlServerTable(configFile.serversKey, { ...foreignEntry, name: FOREIGN_SERVER_NAME });
    return `${SEEDED_TOML_COMMENT}\n\n${foreignTable}`;
  }
  return `${JSON.stringify({ [configFile.serversKey]: { [FOREIGN_SERVER_NAME]: foreignEntry } }, null, 2)}\n`;
}

/**
 * Every server a config declares, by name, read in the config's declared format.
 * @returns The entries, or undefined when the text does not parse or the servers key has the wrong shape.
 */
export function readConfiguredServers (configText: string, configFile: IHostConfigFile): ServerEntriesByName | undefined {
  try {
    if (configFile.format === ConfigFormat.Toml) {
      // A JSON round trip gives the parser's null-prototype tables plain prototypes, so they compare to literals.
      const parsedConfig = JSON.parse(JSON.stringify(parseToml(configText))) as Record<string, unknown>;
      const serverTables = parsedConfig[configFile.serversKey] ?? [];
      if (!Array.isArray(serverTables) || !serverTables.every(isPlainObject)) return undefined;
      return new Map(serverTables.map((serverTable) => [String(serverTable.name), serverTable]));
    }
    const parsedConfig: unknown = JSON.parse(configText);
    const serversObject = isPlainObject(parsedConfig) ? (parsedConfig[configFile.serversKey] ?? {}) : undefined;
    return isPlainObject(serversObject) ? new Map(Object.entries(serversObject)) : undefined;
  } catch {
    return undefined;
  }
}

function escapeRegExp (literalText: string): string {
  return literalText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The names a harness's server listing shows, judged line by line against its driver's listed-server pattern.
 *
 * Output shape: `findListedServers("✓ muggle: muggle serve (stdio)", ["muggle", "foreign-server"], pattern)` → `["muggle"]`
 */
export function findListedServers (listingOutput: string, serverNames: readonly string[], listedServerPattern: string): string[] {
  const outputLines = listingOutput.split(/\r?\n/);
  return serverNames.filter((serverName) => {
    const serverLinePattern = new RegExp(listedServerPattern.replace(LISTED_SERVER_PLACEHOLDER, escapeRegExp(serverName)));
    return outputLines.some((outputLine) => serverLinePattern.test(outputLine));
  });
}
