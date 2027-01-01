import { posix } from "path";
import { normalizeBrainPath } from "../map/brainPath.js";
import { CODE_FENCE } from "../map/constants.js";
import { parseHeading } from "../map/heading.js";
import type { MarkdownHeading } from "../map/types.js";
import type { OpenBrain } from "../documents/types.js";
import { DECISIONS_HEADING, IMPLEMENTED_STATUS, REPLACES_LINE, STATUS_LINE } from "./constants.js";
import type { DesignDecisions } from "./types.js";

/** Each line with its heading, code blocks having none. */
function readLines(text: string): { line: string; heading?: MarkdownHeading }[] {
  let isInCodeBlock = false;
  return text.replace(/^\uFEFF/, "").split(/\r?\n/).map((line) => {
    if (CODE_FENCE.test(line)) isInCodeBlock = !isInCodeBlock;
    const heading = isInCodeBlock ? undefined : parseHeading(line);
    return { line: line, ...(heading ? { heading: heading } : {}) };
  });
}

/** A design's title and its decisions section, with the earlier decision the design says it replaces. */
export function readDesignDecisions(designText: string): DesignDecisions {
  const lines = readLines(designText);
  const title = lines.find(({ heading }) => heading?.level === 1)?.heading?.text;
  const sectionAt = lines.findIndex(({ heading }) => heading !== undefined && DECISIONS_HEADING.test(heading.text));
  if (sectionAt < 0) return { ...(title ? { title: title } : {}), text: "" };
  const sectionLevel = lines[sectionAt].heading?.level ?? 1;
  const after = lines.slice(sectionAt + 1);
  const endAt = after.findIndex(({ heading }) => heading !== undefined && heading.level <= sectionLevel);
  const section = (endAt < 0 ? after : after.slice(0, endAt)).map(({ line }) => line).join("\n").trim();
  const replaces = REPLACES_LINE.exec(designText)?.[0].trim();
  const text = section && replaces && !REPLACES_LINE.test(section) ? `${replaces}\n\n${section}` : section;
  return { ...(title ? { title: title } : {}), text: text };
}

const linkFrom = (documentPath: string, targetPath: string): string => encodeURI(posix.relative(posix.dirname(documentPath), targetPath));

/** Turns a replaced decision's path into a link, when the brain holds that document. */
function linkReplaced(text: string, entryPath: string, brain: OpenBrain): string {
  return text.replace(REPLACES_LINE, (line: string, label: string, value: string) => {
    const path = normalizeBrainPath(value.trim().replace(/^`(.*)`$/, "$1"));
    try {
      if (path === undefined || !brain.source.read(path)) return line;
    } catch {
      return line;
    }
    return `${label}[${path}](${linkFrom(entryPath, path)})`;
  });
}

/** A decision entry as a Markdown page. */
export function formatEntry(
  entry: { title: string; text: string; date: string; designPath?: string },
  entryPath: string,
  brain: OpenBrain,
): string {
  const [first, ...rest] = entry.text.trim().split(/\r?\n/);
  const body = (parseHeading(first)?.level === 1 ? rest : [first, ...rest]).join("\n").trim();
  return [
    `# ${entry.title}`,
    "",
    "- **Status:** Accepted",
    `- **Date:** ${entry.date}`,
    ...(entry.designPath ? [`- **Design:** [${entry.designPath}](${linkFrom(entryPath, entry.designPath)})`] : []),
    "",
    linkReplaced(body, entryPath, brain),
    "",
  ].join("\n");
}

const findStatusLine = (lines: { line: string; heading?: MarkdownHeading }[]): number => {
  const bodyAt = lines.findIndex(({ heading }) => heading !== undefined && heading.level > 1);
  return (bodyAt < 0 ? lines : lines.slice(0, bodyAt)).findIndex(({ line }) => STATUS_LINE.test(line));
};

/** Whether a design already says it was implemented. */
export function isMarkedImplemented(designText: string): boolean {
  const lines = readLines(designText);
  const status = STATUS_LINE.exec(lines[findStatusLine(lines)]?.line ?? "")?.[2];
  return status !== undefined && status.startsWith(IMPLEMENTED_STATUS);
}

/** The design with its status set to implemented, adding a status line under the title when there is none. */
export function markImplemented(designText: string, date: string): string {
  const lines = readLines(designText);
  const written = designText.split(/\r?\n/);
  const statusAt = findStatusLine(lines);
  const value = `${IMPLEMENTED_STATUS} ${date}`;
  if (statusAt >= 0) {
    written[statusAt] = `${STATUS_LINE.exec(written[statusAt])?.[1] ?? "Status: "}${value}`;
  } else {
    const titleAt = lines.findIndex(({ heading }) => heading?.level === 1);
    const frontMatterEnd = titleAt < 0 && lines[0].line === "---" ? lines.findIndex(({ line }, index) => index > 0 && line === "---") : -1;
    const insertAt = Math.max(titleAt, frontMatterEnd) + 1;
    written.splice(insertAt, 0, ...(insertAt > 0 ? [""] : []), `**Status:** ${value}`, ...(insertAt > 0 ? [] : [""]));
  }
  return written.join(designText.includes("\r\n") ? "\r\n" : "\n");
}
