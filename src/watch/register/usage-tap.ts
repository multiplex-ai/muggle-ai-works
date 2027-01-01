import { join } from "path";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "../../service-isolation/guarded-fs.js";
import { WATCH_BIN_DIR_NAME } from "../constants.js";
import { CLAUDE_USAGE_FILE, USAGE_TAP_COMMAND_PATTERN, USAGE_TAP_FILE } from "./constants.js";
import { UsageTapOutcome } from "./types.js";

// The command's JSON string is replaced in place, so the file keeps the user's own formatting.
const STATUS_LINE_COMMAND_LITERAL = /("statusLine"\s*:\s*\{[^{}]*?"command"\s*:\s*)("(?:[^"\\]|\\.)*")/;

interface ClaudeSettings {
  statusLine?: { type?: string; command?: unknown };
}

function parseSettings(settingsText: string): ClaudeSettings | undefined {
  try {
    const parsed = JSON.parse(settingsText) as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as ClaudeSettings) : undefined;
  } catch {
    return undefined;
  }
}

function shellQuoted(text: string): string {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}

function shellUnquoted(quoted: string): string {
  return quoted.slice(1, -1).replaceAll(`'\\''`, "'");
}

function replaceCommand(settingsText: string, command: string): string | undefined {
  if (!STATUS_LINE_COMMAND_LITERAL.test(settingsText)) return undefined;
  return settingsText.replace(STATUS_LINE_COMMAND_LITERAL, (_, before: string) => `${before}${JSON.stringify(command)}`);
}

/**
 * Put the usage tap in front of the user's Claude status line command, or add
 * a silent one where there is none. The script is copied into the watch dir,
 * so removing the package leaves the status line working.
 *
 * @param tapScriptPath - The shipped script to copy.
 */
export function installUsageTap(settingsFile: string, watchDir: string, tapScriptPath: string): UsageTapOutcome {
  const settingsText = existsSync(settingsFile) ? readFileSync(settingsFile, "utf-8") : "{}";
  const settings = parseSettings(settingsText);
  if (settings === undefined) return UsageTapOutcome.SettingsUnreadable;
  const userCommand = typeof settings.statusLine?.command === "string" ? settings.statusLine.command : undefined;
  if (userCommand !== undefined && USAGE_TAP_COMMAND_PATTERN.test(userCommand)) return UsageTapOutcome.AlreadyInstalled;

  const binDir = join(watchDir, WATCH_BIN_DIR_NAME);
  const stagedScript = join(binDir, USAGE_TAP_FILE);
  const tapCommand = ["bash", ...[stagedScript, join(watchDir, CLAUDE_USAGE_FILE)].map((path) => shellQuoted(path.replaceAll("\\", "/")))];
  const wrapped = userCommand === undefined
    ? `${JSON.stringify({ ...settings, statusLine: { type: "command", command: tapCommand.join(" ") } }, null, 2)}\n`
    : replaceCommand(settingsText, [...tapCommand, shellQuoted(userCommand)].join(" "));
  if (wrapped === undefined) return UsageTapOutcome.SettingsUnreadable;

  mkdirSync(binDir, { recursive: true });
  writeFileSync(stagedScript, readFileSync(tapScriptPath, "utf-8"));
  writeFileSync(settingsFile, wrapped);
  return UsageTapOutcome.Installed;
}

/** Take the usage tap out, leaving the user's own status line command as it was. */
export function removeUsageTap(settingsFile: string): UsageTapOutcome {
  if (!existsSync(settingsFile)) return UsageTapOutcome.NotInstalled;
  const settingsText = readFileSync(settingsFile, "utf-8");
  const settings = parseSettings(settingsText);
  if (settings === undefined) return UsageTapOutcome.SettingsUnreadable;
  const wrappedCommand = typeof settings.statusLine?.command === "string" ? settings.statusLine.command : "";
  const tapParts = wrappedCommand.match(USAGE_TAP_COMMAND_PATTERN);
  if (tapParts === null) return UsageTapOutcome.NotInstalled;
  if (tapParts[1] === undefined) {
    const { statusLine: _tapOnly, ...otherSettings } = settings;
    writeFileSync(settingsFile, `${JSON.stringify(otherSettings, null, 2)}\n`);
    return UsageTapOutcome.Removed;
  }
  const restored = replaceCommand(settingsText, shellUnquoted(tapParts[1]));
  if (restored === undefined) return UsageTapOutcome.SettingsUnreadable;
  writeFileSync(settingsFile, restored);
  return UsageTapOutcome.Removed;
}
