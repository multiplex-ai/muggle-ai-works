import { isDeepStrictEqual } from "util";

import { parse } from "smol-toml";

import {
  MUGGLE_SERVER_NAME,
  TOML_MULTILINE_STRING_DELIMITERS,
  UNEDITABLE_KEYED_TOML_SERVERS_DETAIL,
  UNEDITABLE_TOML_SERVERS_DETAIL,
  UNPARSEABLE_TOML_CONFIG_DETAIL,
} from "./constants.js";
import { HostConfigChange, ServerEntryShape, TomlServersLayout } from "./types.js";
import type { ITomlConfigEdit } from "./types.js";

type TomlTable = Record<string, unknown>;

interface ITomlLine {
  text: string;
  /** Offset of the line's first character in the file. */
  start: number;
  /** Offset just past the line's terminator. */
  end: number;
  /** Blank or comment-only, outside any multi-line string or value. */
  isTrivia: boolean;
  /** Key path of the `[table]` or `[[array table]]` header this line is, when it is one. */
  headerKeyPath?: string[];
  isArrayTableHeader: boolean;
}

/** Lines of one server's tables, header through its last content line. */
interface ITomlTableSpan {
  startLineIndex: number;
  lastContentLineIndex: number;
}

/** Works' servers in a TOML config, once parsed and matched to their text. */
type ReadTomlServers =
  | { isEditable: false; detail: string; }
  | { isEditable: true; parsedConfig: TomlTable; muggleServers: TomlTable[]; muggleSpans: ITomlTableSpan[]; lines: ITomlLine[]; };

function isTomlTable (candidate: unknown): candidate is TomlTable {
  return typeof candidate === "object" && candidate !== null && !Array.isArray(candidate) && !(candidate instanceof Date);
}

/** A parsed value with plain prototypes, so it compares equal to a literal built in code. */
function toPlainValue (parsedValue: unknown): unknown {
  if (Array.isArray(parsedValue)) return parsedValue.map(toPlainValue);
  if (!isTomlTable(parsedValue)) return parsedValue;
  return Object.fromEntries(Object.entries(parsedValue).map(([key, nestedValue]) => [key, toPlainValue(nestedValue)]));
}

function tryParseToml (configText: string): TomlTable | undefined {
  try {
    return toPlainValue(parse(configText)) as TomlTable;
  } catch {
    return undefined;
  }
}

function formatTomlKey (key: string): string {
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : JSON.stringify(key);
}

function formatTomlValue (tomlValue: unknown): string {
  if (Array.isArray(tomlValue)) return `[${tomlValue.map(formatTomlValue).join(", ")}]`;
  if (isTomlTable(tomlValue)) {
    const pairs = Object.entries(tomlValue).map(([key, nestedValue]) => `${formatTomlKey(key)} = ${formatTomlValue(nestedValue)}`);
    return pairs.length === 0 ? "{}" : `{ ${pairs.join(", ")} }`;
  }
  // A JSON string literal is a valid TOML basic string: both escape quotes, backslashes and control characters alike.
  return typeof tomlValue === "string" ? JSON.stringify(tomlValue) : String(tomlValue);
}

/** How a TOML config holds servers of this entry shape: only a shape that carries its own name sits in an array. */
export function resolveTomlServersLayout (entryShape: ServerEntryShape): TomlServersLayout {
  return entryShape === ServerEntryShape.NamedStdioTable ? TomlServersLayout.ArrayOfTables : TomlServersLayout.KeyedTables;
}

/**
 * One server as TOML text, nested tables written inline: a `[[serversKey]]` element carrying `name`, or a
 * `[serversKey.<name>]` table.
 *
 * Output shape: `KeyedTables` → `[mcp_servers.muggle]\ncommand = "muggle"\nargs = ["serve"]\nenv = { MUGGLE_MCP_HOST = "grok-build" }\n`
 */
export function renderTomlServerTable (
  serversKey: string,
  layout: TomlServersLayout,
  serverName: string,
  serverTable: TomlTable,
  lineEnding = "\n",
): string {
  const isArrayTable = layout === TomlServersLayout.ArrayOfTables;
  const header = isArrayTable ? `[[${formatTomlKey(serversKey)}]]` : `[${formatTomlKey(serversKey)}.${formatTomlKey(serverName)}]`;
  const bodyTable = isArrayTable ? { ...serverTable, name: serverName } : serverTable;
  const bodyLines = Object.entries(bodyTable).map(([key, tableValue]) => `${formatTomlKey(key)} = ${formatTomlValue(tableValue)}`);
  return [header, ...bodyLines].map((line) => `${line}${lineEnding}`).join("");
}

function parseHeaderKeyPath (headerKeyText: string): string[] {
  const keyParts: string[] = [];
  let currentPart = "";
  let openQuote: string | undefined;
  for (const character of headerKeyText) {
    if (openQuote) {
      currentPart += character;
      if (character === openQuote && !currentPart.endsWith(`\\${openQuote}`)) openQuote = undefined;
    } else if (character === "\"" || character === "'") {
      openQuote = character;
      currentPart += character;
    } else if (character === ".") {
      keyParts.push(currentPart);
      currentPart = "";
    } else {
      currentPart += character;
    }
  }
  keyParts.push(currentPart);
  return keyParts.map((keyPart) => {
    const trimmedPart = keyPart.trim();
    if (trimmedPart.startsWith("\"")) return JSON.parse(trimmedPart) as string;
    if (trimmedPart.startsWith("'")) return trimmedPart.slice(1, -1);
    return trimmedPart;
  });
}

/**
 * Split TOML text into lines, marking table headers and trivia. Tracks multi-line strings and values that span
 * lines, so a `[` that opens a line inside one is never read as a header.
 */
function scanTomlLines (configText: string): ITomlLine[] {
  const lines: ITomlLine[] = [];
  let openMultilineDelimiter: string | undefined;
  let valueNestingDepth = 0;
  let lineStart = 0;
  while (lineStart < configText.length) {
    const newlineIndex = configText.indexOf("\n", lineStart);
    const lineEnd = newlineIndex === -1 ? configText.length : newlineIndex + 1;
    const lineText = configText.slice(lineStart, lineEnd).replace(/\r?\n$/, "");
    const trimmedLine = lineText.trim();
    const startsInsideValue = openMultilineDelimiter !== undefined || valueNestingDepth > 0;
    const scannedLine: ITomlLine = { text: lineText, start: lineStart, end: lineEnd, isTrivia: false, isArrayTableHeader: false };
    lines.push(scannedLine);
    lineStart = lineEnd;

    if (!startsInsideValue && (trimmedLine === "" || trimmedLine.startsWith("#"))) {
      scannedLine.isTrivia = true;
      continue;
    }
    // Outside any value, TOML allows a line to open with `[` only as a table header.
    if (!startsInsideValue && trimmedLine.startsWith("[")) {
      const arrayTableMatch = /^\[\[(.*?)\]\]\s*(#.*)?$/.exec(trimmedLine);
      const tableMatch = arrayTableMatch ?? /^\[(.*?)\]\s*(#.*)?$/.exec(trimmedLine);
      if (tableMatch) {
        scannedLine.isArrayTableHeader = arrayTableMatch !== null;
        scannedLine.headerKeyPath = parseHeaderKeyPath(tableMatch[1]);
      }
      continue;
    }

    let characterIndex = 0;
    while (characterIndex < lineText.length) {
      const remainingText = lineText.slice(characterIndex);
      if (openMultilineDelimiter) {
        if (openMultilineDelimiter === "\"\"\"" && remainingText.startsWith("\\")) {
          characterIndex += 2;
        } else if (remainingText.startsWith(openMultilineDelimiter)) {
          characterIndex += openMultilineDelimiter.length;
          openMultilineDelimiter = undefined;
        } else {
          characterIndex += 1;
        }
        continue;
      }
      const openedDelimiter = TOML_MULTILINE_STRING_DELIMITERS.find((delimiter) => remainingText.startsWith(delimiter));
      if (openedDelimiter) {
        openMultilineDelimiter = openedDelimiter;
        characterIndex += openedDelimiter.length;
        continue;
      }
      const character = lineText[characterIndex];
      if (character === "#") break;
      if (character === "\"" || character === "'") {
        characterIndex = skipSingleLineString(lineText, characterIndex);
        continue;
      }
      if (character === "[" || character === "{") valueNestingDepth += 1;
      if (character === "]" || character === "}") valueNestingDepth = Math.max(0, valueNestingDepth - 1);
      characterIndex += 1;
    }
  }
  return lines;
}

/** Index just past the single-line string that opens at `quoteIndex`. */
function skipSingleLineString (lineText: string, quoteIndex: number): number {
  const quote = lineText[quoteIndex];
  let characterIndex = quoteIndex + 1;
  while (characterIndex < lineText.length) {
    if (quote === "\"" && lineText[characterIndex] === "\\") {
      characterIndex += 2;
      continue;
    }
    if (lineText[characterIndex] === quote) return characterIndex + 1;
    characterIndex += 1;
  }
  return characterIndex;
}

/** One span per `[[serversKey]]` element, each covering its header, keys and `[serversKey.x]` sub-tables. */
function locateServerTableSpans (lines: ITomlLine[], serversKey: string): ITomlTableSpan[] {
  const spans: ITomlTableSpan[] = [];
  let openSpan: ITomlTableSpan | undefined;
  lines.forEach((line, lineIndex) => {
    if (line.headerKeyPath) {
      const isServerElementHeader = line.isArrayTableHeader && line.headerKeyPath.length === 1 && line.headerKeyPath[0] === serversKey;
      const isServerSubTableHeader = line.headerKeyPath.length > 1 && line.headerKeyPath[0] === serversKey;
      if (isServerElementHeader) {
        openSpan = { startLineIndex: lineIndex, lastContentLineIndex: lineIndex };
        spans.push(openSpan);
        return;
      }
      if (!isServerSubTableHeader) openSpan = undefined;
    }
    if (openSpan && !line.isTrivia) openSpan.lastContentLineIndex = lineIndex;
  });
  return spans;
}

/**
 * One span per run of `[serversKey.serverName]` and `[serversKey.serverName.x]` headers; TOML lets a server's
 * sub-tables sit apart from its main table, so one server can have several spans.
 */
function locateKeyedServerTableSpans (lines: ITomlLine[], serversKey: string, serverName: string): ITomlTableSpan[] {
  const spans: ITomlTableSpan[] = [];
  let openSpan: ITomlTableSpan | undefined;
  lines.forEach((line, lineIndex) => {
    if (line.headerKeyPath) {
      const [headerServersKey, headerServerName] = line.headerKeyPath;
      const isServerHeader = line.headerKeyPath.length > 1 && headerServersKey === serversKey && headerServerName === serverName;
      if (!isServerHeader) {
        openSpan = undefined;
        return;
      }
      if (!openSpan) {
        openSpan = { startLineIndex: lineIndex, lastContentLineIndex: lineIndex };
        spans.push(openSpan);
      }
    }
    if (openSpan && !line.isTrivia) openSpan.lastContentLineIndex = lineIndex;
  });
  return spans;
}

function isMuggleServer (serverTable: unknown): boolean {
  return isTomlTable(serverTable) && serverTable.name === MUGGLE_SERVER_NAME;
}

function readArrayTableServers (parsedConfig: TomlTable, lines: ITomlLine[], serversKey: string): ReadTomlServers {
  const serversValue = parsedConfig[serversKey] ?? [];
  if (!Array.isArray(serversValue) || !serversValue.every(isTomlTable)) {
    return { isEditable: false, detail: UNEDITABLE_TOML_SERVERS_DETAIL };
  }
  const spans = locateServerTableSpans(lines, serversKey);
  // Fewer headers than parsed elements means some servers sit in an inline array, which a new table cannot extend.
  if (spans.length !== serversValue.length) return { isEditable: false, detail: UNEDITABLE_TOML_SERVERS_DETAIL };
  return {
    isEditable: true,
    parsedConfig: parsedConfig,
    muggleServers: serversValue.filter(isMuggleServer),
    muggleSpans: spans.filter((_span, serverIndex) => isMuggleServer(serversValue[serverIndex])),
    lines: lines,
  };
}

function readKeyedTableServers (parsedConfig: TomlTable, lines: ITomlLine[], serversKey: string): ReadTomlServers {
  const serversValue = parsedConfig[serversKey] ?? {};
  if (!isTomlTable(serversValue)) return { isEditable: false, detail: UNEDITABLE_KEYED_TOML_SERVERS_DETAIL };
  const muggleServer = serversValue[MUGGLE_SERVER_NAME];
  const muggleSpans = locateKeyedServerTableSpans(lines, serversKey, MUGGLE_SERVER_NAME);
  if (muggleServer === undefined) {
    return { isEditable: true, parsedConfig: parsedConfig, muggleServers: [], muggleSpans: [], lines: lines };
  }
  // A server defined inline or by dotted keys has no header of its own, so no span to replace or remove.
  if (!isTomlTable(muggleServer) || muggleSpans.length === 0) {
    return { isEditable: false, detail: UNEDITABLE_KEYED_TOML_SERVERS_DETAIL };
  }
  return { isEditable: true, parsedConfig: parsedConfig, muggleServers: [muggleServer], muggleSpans: muggleSpans, lines: lines };
}

function readTomlServers (configText: string, serversKey: string, layout: TomlServersLayout): ReadTomlServers {
  const parsedConfig = tryParseToml(configText);
  if (!parsedConfig) return { isEditable: false, detail: UNPARSEABLE_TOML_CONFIG_DETAIL };
  const lines = scanTomlLines(configText);
  return layout === TomlServersLayout.ArrayOfTables
    ? readArrayTableServers(parsedConfig, lines, serversKey)
    : readKeyedTableServers(parsedConfig, lines, serversKey);
}

/** Works' servers in a parsed config, for checking an edit left exactly the expected ones. */
function listMuggleServers (parsedConfig: TomlTable, serversKey: string, layout: TomlServersLayout): unknown[] {
  const serversValue = parsedConfig[serversKey];
  if (layout === TomlServersLayout.ArrayOfTables) return Array.isArray(serversValue) ? serversValue.filter(isMuggleServer) : [];
  return isTomlTable(serversValue) && serversValue[MUGGLE_SERVER_NAME] !== undefined ? [serversValue[MUGGLE_SERVER_NAME]] : [];
}

/** The config without Works' servers, an emptied servers value dropped, for comparing everything Works must not touch. */
function withoutMuggleServers (parsedConfig: TomlTable, serversKey: string, layout: TomlServersLayout): TomlTable {
  const { [serversKey]: servers, ...otherKeys } = parsedConfig;
  if (layout === TomlServersLayout.ArrayOfTables) {
    if (!Array.isArray(servers)) return parsedConfig;
    const foreignServers = servers.filter((serverTable) => !isMuggleServer(serverTable));
    return foreignServers.length === 0 ? otherKeys : { ...otherKeys, [serversKey]: foreignServers };
  }
  if (!isTomlTable(servers)) return parsedConfig;
  const { [MUGGLE_SERVER_NAME]: _muggleServer, ...foreignServers } = servers;
  return Object.keys(foreignServers).length === 0 ? otherKeys : { ...otherKeys, [serversKey]: foreignServers };
}

function detectLineEnding (configText: string): string {
  return configText.includes("\r\n") ? "\r\n" : "\n";
}

/** Text range a span occupies; a removal also takes one blank line above it, the separator an append adds. */
function spanRange (lines: ITomlLine[], span: ITomlTableSpan, isRemoval: boolean): { start: number; end: number; } {
  const lineAbove = lines[span.startLineIndex - 1];
  const takesBlankLineAbove = isRemoval && lineAbove !== undefined && lineAbove.text.trim() === "";
  return {
    start: takesBlankLineAbove ? lineAbove.start : lines[span.startLineIndex].start,
    end: lines[span.lastContentLineIndex].end,
  };
}

/** Apply edits to a text, latest first so earlier offsets stay valid. */
function spliceText (configText: string, edits: Array<{ start: number; end: number; replacement: string; }>): string {
  return [...edits]
    .sort((first, second) => second.start - first.start)
    .reduce((editedText, edit) => `${editedText.slice(0, edit.start)}${edit.replacement}${editedText.slice(edit.end)}`, configText);
}

function uneditableServersDetail (layout: TomlServersLayout): string {
  return layout === TomlServersLayout.ArrayOfTables ? UNEDITABLE_TOML_SERVERS_DETAIL : UNEDITABLE_KEYED_TOML_SERVERS_DETAIL;
}

/** True when the edited text parses, carries exactly the expected Works servers, and leaves everything else equal. */
function isSafeEdit (
  originalConfig: TomlTable,
  nextConfigText: string,
  serversKey: string,
  layout: TomlServersLayout,
  desiredTable?: TomlTable,
): boolean {
  const nextConfig = tryParseToml(nextConfigText);
  if (!nextConfig) return false;
  const expectedMuggleServers = desiredTable ? [desiredTable] : [];
  return isDeepStrictEqual(listMuggleServers(nextConfig, serversKey, layout), expectedMuggleServers)
    && isDeepStrictEqual(withoutMuggleServers(nextConfig, serversKey, layout), withoutMuggleServers(originalConfig, serversKey, layout));
}

/**
 * The edit that registers Works' server table in a TOML config: replace Works' own table text, or append one at the
 * end, leaving every other byte as it was.
 * @param configText - The file's text, or undefined when it does not exist.
 */
export function planTomlServerInstall (
  configText: string | undefined,
  serversKey: string,
  layout: TomlServersLayout,
  desiredTable: TomlTable,
): ITomlConfigEdit {
  const existingText = configText ?? "";
  const readServers = readTomlServers(existingText, serversKey, layout);
  if (!readServers.isEditable) return { change: HostConfigChange.SkippedInvalidConfig, detail: readServers.detail };

  const { muggleServers, muggleSpans } = readServers;
  if (muggleServers.length === 1 && isDeepStrictEqual(muggleServers[0], desiredTable)) {
    return { change: HostConfigChange.Unchanged };
  }

  const lineEnding = detectLineEnding(existingText);
  const renderedTable = renderTomlServerTable(serversKey, layout, MUGGLE_SERVER_NAME, desiredTable, lineEnding);
  let nextConfigText: string;
  if (muggleSpans.length === 0) {
    const terminatedText = existingText === "" || existingText.endsWith("\n") ? existingText : `${existingText}${lineEnding}`;
    nextConfigText = terminatedText === "" ? renderedTable : `${terminatedText}${lineEnding}${renderedTable}`;
  } else {
    const [replacedSpan, ...duplicateSpans] = muggleSpans;
    nextConfigText = spliceText(existingText, [
      { ...spanRange(readServers.lines, replacedSpan, false), replacement: renderedTable },
      ...duplicateSpans.map((duplicateSpan) => ({ ...spanRange(readServers.lines, duplicateSpan, true), replacement: "" })),
    ]);
  }

  if (!isSafeEdit(readServers.parsedConfig, nextConfigText, serversKey, layout, desiredTable)) {
    return { change: HostConfigChange.SkippedInvalidConfig, detail: uneditableServersDetail(layout) };
  }
  return {
    change: muggleSpans.length === 0 ? HostConfigChange.Added : HostConfigChange.Updated,
    nextConfigText: nextConfigText,
  };
}

/**
 * The edit that removes Works' server tables from a TOML config, and nothing else.
 * @param configText - The file's text, or undefined when it does not exist.
 */
export function planTomlServerUninstall (configText: string | undefined, serversKey: string, layout: TomlServersLayout): ITomlConfigEdit {
  if (configText === undefined) return { change: HostConfigChange.Absent };
  const readServers = readTomlServers(configText, serversKey, layout);
  if (!readServers.isEditable) return { change: HostConfigChange.SkippedInvalidConfig, detail: readServers.detail };
  if (readServers.muggleSpans.length === 0) return { change: HostConfigChange.Absent };

  const nextConfigText = spliceText(
    configText,
    readServers.muggleSpans.map((muggleSpan) => ({ ...spanRange(readServers.lines, muggleSpan, true), replacement: "" })),
  );
  if (!isSafeEdit(readServers.parsedConfig, nextConfigText, serversKey, layout)) {
    return { change: HostConfigChange.SkippedInvalidConfig, detail: uneditableServersDetail(layout) };
  }
  return { change: HostConfigChange.Removed, nextConfigText: nextConfigText };
}
