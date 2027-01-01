import { normalizeBrainPath } from "./brainPath.js";
import {
  CODE_FENCE,
  HOLDS_COLUMN,
  MAP_INTRODUCTION,
  MARKDOWN_BULLET,
  MARKDOWN_LINK,
  PATH_COLUMN,
  PLACES_HEADING,
  SECTION_COLUMN,
  TABLE_DIVIDER,
  WRITING_RULES_HEADING,
} from "./constants.js";
import { parseHeading } from "./heading.js";
import { BrainSection, type BrainMap, type BrainMapPlace } from "./types.js";

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

const formatCell = (text: string): string => oneLine(text).replace(/[\\|]/g, "\\$&");

const formatRow = (cells: string[]): string => `| ${cells.join(" | ")} |`;

/** The map as a Markdown page. */
export function formatBrainMap(map: BrainMap): string {
  return [
    `# ${oneLine(map.name)}`,
    "",
    MAP_INTRODUCTION,
    "",
    `## ${PLACES_HEADING}`,
    "",
    formatRow([SECTION_COLUMN, PATH_COLUMN, HOLDS_COLUMN]),
    formatRow(["---", "---", "---"]),
    ...map.places.map((place) => formatRow([formatCell(place.label), `\`${formatCell(place.path)}\``, formatCell(place.holds)])),
    "",
    `## ${WRITING_RULES_HEADING}`,
    "",
    ...map.writingRules.map((rule) => `- ${oneLine(rule)}`),
    "",
  ].join("\n");
}

function splitRow(line: string): string[] {
  const row = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  return row.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\([\\|])/g, "$1"));
}

function readPathCell(cell: string): string {
  const unquoted = cell.replace(/^`(.*)`$/, "$1");
  return MARKDOWN_LINK.exec(unquoted)?.[1] ?? unquoted;
}

const plainText = (cell: string): string => cell.replace(/^(\*\*|__|`)(.*)\1$/, "$2");

function withoutCodeBlocks(text: string): string[] {
  let isInCodeBlock = false;
  return text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => {
    if (!CODE_FENCE.test(line)) return !isInCodeBlock;
    isInCodeBlock = !isInCodeBlock;
    return false;
  });
}

// Rows as written, paths unchecked.
function readRows(lines: string[]): BrainMapPlace[] {
  const dividerAt = lines.findIndex((line, index) => {
    if (index === 0 || !line.includes("|") || !line.includes("-") || !TABLE_DIVIDER.test(line)) return false;
    const headers = splitRow(lines[index - 1]).map((header) => header.toLowerCase());
    return headers.includes(SECTION_COLUMN.toLowerCase()) && headers.includes(PATH_COLUMN.toLowerCase());
  });
  if (dividerAt < 0) return [];
  const columns = splitRow(lines[dividerAt - 1]).map((header) => header.toLowerCase());
  const places: BrainMapPlace[] = [];
  for (const line of lines.slice(dividerAt + 1)) {
    if (!line.includes("|")) break;
    const cells = splitRow(line);
    const cellOf = (column: string): string => cells[columns.indexOf(column.toLowerCase())] ?? "";
    const label = plainText(cellOf(SECTION_COLUMN));
    const path = readPathCell(cellOf(PATH_COLUMN));
    if (label && path) places.push({ label: label, path: path, holds: cellOf(HOLDS_COLUMN) });
  }
  return places;
}

const parsePlaces = (lines: string[]): BrainMapPlace[] =>
  readRows(lines).flatMap((row) => {
    const path = normalizeBrainPath(row.path);
    return path === undefined ? [] : [{ ...row, path: path }];
  });

/** The paths a map page names that leave the brain, which {@link parseBrainMap} leaves out. */
export function findRefusedMapPaths(text: string): string[] {
  return readRows(withoutCodeBlocks(text)).map((row) => row.path).filter((path) => normalizeBrainPath(path) === undefined);
}

function parseWritingRules(lines: string[]): string[] {
  const rules: string[] = [];
  let isInRules = false;
  for (const line of lines) {
    const heading = parseHeading(line);
    if (heading) {
      isInRules = heading.text.toLowerCase() === WRITING_RULES_HEADING.toLowerCase();
      continue;
    }
    if (!isInRules) continue;
    const bullet = MARKDOWN_BULLET.exec(line);
    if (bullet) rules.push(bullet[1].trimEnd());
    else if (rules.length > 0 && /^\s+\S/.test(line)) rules[rules.length - 1] += ` ${line.trim()}`;
  }
  return rules;
}

/** Reads a map page, hand-edited or not; whatever it does not state comes back empty. */
export function parseBrainMap(text: string): BrainMap {
  const lines = withoutCodeBlocks(text);
  const title = lines.map(parseHeading).find((heading) => heading?.level === 1);
  return { name: title?.text ?? "", places: parsePlaces(lines), writingRules: parseWritingRules(lines) };
}

/** Each section's path: the map's, else the setting's, else the section's own name. */
export function resolveSectionPaths(
  map: BrainMap | undefined,
  settingPaths: Partial<Record<BrainSection, string>>,
): Record<BrainSection, string> {
  const pathOf = (section: BrainSection): string =>
    map?.places.find((place) => place.label.toLowerCase() === section)?.path ?? settingPaths[section] ?? section;
  return {
    [BrainSection.Decisions]: pathOf(BrainSection.Decisions),
    [BrainSection.Designs]: pathOf(BrainSection.Designs),
    [BrainSection.Facts]: pathOf(BrainSection.Facts),
  };
}
