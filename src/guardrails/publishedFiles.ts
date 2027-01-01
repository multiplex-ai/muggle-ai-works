import { closeSync, openSync, readFileSync, readSync, statSync } from "fs";
import { basename, extname } from "path";
import { PROSE_EXTENSIONS } from "../brain/leak/constants.js";
import { TextKind, type PublishedText } from "../brain/leak/types.js";
import { BASE64_TEXT, BINARY_PROBE_BYTES, GIT_BASH_DRIVE_PATH, HOME_PREFIX, MAX_PUBLISHED_FILE_BYTES } from "./constants.js";
import { resolveShellPath } from "./shellPath.js";

/** The path a shell word may name: bare, or after `<`, `@` or an option's `=`. */
export function toFilePath(word: string, directory: string, homeDirectory: string): string {
  const named = word.replace(/^(?:\d*<|[^=\s]*=@?|@)/, "").replace(HOME_PREFIX, () => homeDirectory);
  const drivePath = process.platform === "win32" ? GIT_BASH_DRIVE_PATH.exec(named) : null;
  return resolveShellPath(drivePath ? `${drivePath[1]}:/${drivePath[2] ?? ""}` : named, directory);
}

function isBinary(filePath: string): boolean {
  const descriptor = openSync(filePath, "r");
  try {
    const head = Buffer.alloc(BINARY_PROBE_BYTES);
    return head.subarray(0, readSync(descriptor, head, 0, head.length, 0)).includes(0);
  } finally {
    closeSync(descriptor);
  }
}

const decodeBase64 = (text: string): string => (BASE64_TEXT.test(text) ? Buffer.from(text, "base64").toString("utf8").replaceAll("\0", "") : "");

/** Every text an API payload carries; files committed through the API arrive encoded beside their path. */
function collectPayloadTexts(value: unknown, label: string): PublishedText[] {
  if (typeof value === "string") return [{ label: label, text: `${value}\n${decodeBase64(value)}`, kind: TextKind.Prose }];
  if (value === null || typeof value !== "object") return [];
  const { path, contents, content, ...rest } = value as Record<string, unknown>;
  const fileText = contents ?? content;
  if (typeof path !== "string" || typeof fileText !== "string") return Object.values(value).flatMap((part) => collectPayloadTexts(part, label));
  const kind = PROSE_EXTENSIONS.has(extname(path).toLowerCase()) ? TextKind.Prose : TextKind.Code;
  return [
    { label: `${path} in ${label}`, text: `${path}\n${decodeBase64(fileText) || fileText}`, kind: kind },
    ...Object.values(rest).flatMap((part) => collectPayloadTexts(part, label)),
  ];
}

/**
 * The texts of a file a command names; none when it names no file, or a binary one.
 * @throws When the file is there but cannot be read, or is too large to check.
 */
export function readPublishedFile(filePath: string): PublishedText[] {
  const stats = statSync(filePath, { throwIfNoEntry: false });
  if (!stats?.isFile() || isBinary(filePath)) return [];
  if (stats.size > MAX_PUBLISHED_FILE_BYTES) throw new Error(`${filePath} is too large to check.`);
  const label = basename(filePath);
  const text = readFileSync(filePath, "utf8");
  try {
    const payload: unknown = JSON.parse(text);
    if (payload !== null && typeof payload === "object") return collectPayloadTexts(payload, label);
  } catch {
    // Not a payload: checked as written.
  }
  return [{ label: label, text: `${text}\n${decodeBase64(text)}`, kind: TextKind.Prose }];
}
