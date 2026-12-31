/**
 * What a shell command made: the files it names as its output, and the text it published to a code host.
 */

import * as fs from "fs";
import * as path from "path";

import {
  TASTE_CHECK_ARTIFACT_MAX_CHARACTERS,
  TASTE_HEREDOC_PATTERN,
  TASTE_MUGGLE_POST_MARKER_PATTERN,
  TASTE_MUGGLE_POST_PATTERN,
  TASTE_NON_FILE_OUTPUTS,
  TASTE_OUTPUT_CMDLET_PATTERN,
  TASTE_OUTPUT_FLAG_PATTERN,
  TASTE_OUTPUT_REDIRECT_PATTERN,
  TASTE_PUBLISH_API_PATTERN,
  TASTE_PUBLISH_COMMAND_PATTERN,
  TASTE_PUBLISH_FILE_FLAG_PATTERN,
  TASTE_PUBLISH_TEXT_FLAG_PATTERN,
} from "./constants.js";

function unquoteShellWord(shellWord: string): string {
  if (shellWord.length >= 2 && shellWord.startsWith('"') && shellWord.endsWith('"')) {
    return shellWord.slice(1, -1).replace(/\\(["\\$`])/g, "$1").replace(/\\n/g, "\n");
  }
  if (shellWord.length >= 2 && shellWord.startsWith("'") && shellWord.endsWith("'")) return shellWord.slice(1, -1);
  return shellWord;
}

// A word still holding a variable or a substitution names a path only the shell knew.
function isLiteralPath(candidatePath: string): boolean {
  return candidatePath.length > 0 && !/[$`*?]/.test(candidatePath) && !TASTE_NON_FILE_OUTPUTS.includes(candidatePath.toLowerCase());
}

function collectMatches(command: string, pattern: RegExp): string[] {
  return [...command.matchAll(new RegExp(pattern.source, pattern.flags))].map((match) => unquoteShellWord(match[1] ?? ""));
}

/**
 * The files a command names as its output: an output flag, a redirection or tee, or a PowerShell write cmdlet.
 * @param command - The command line.
 * @param cwd - Its working directory, which relative paths resolve against.
 * @returns Absolute paths, each once.
 */
export function listCommandOutputPaths(command: string, cwd: string): string[] {
  const withoutHeredocs = command.replace(new RegExp(TASTE_HEREDOC_PATTERN.source, TASTE_HEREDOC_PATTERN.flags), "");
  const namedPaths = [
    ...collectMatches(withoutHeredocs, TASTE_OUTPUT_FLAG_PATTERN),
    ...collectMatches(withoutHeredocs, TASTE_OUTPUT_REDIRECT_PATTERN),
    ...collectMatches(withoutHeredocs, TASTE_OUTPUT_CMDLET_PATTERN),
  ].filter(isLiteralPath);
  return [...new Set(namedPaths.map((namedPath) => path.resolve(cwd, namedPath)))];
}

/**
 * Whether a command publishes text to a code host and is not one of Muggle's own posts.
 * @param command - The command line.
 * @returns True for a pull or merge request, issue, comment, review or release Muggle did not render.
 */
export function isPublishingCommand(command: string): boolean {
  if (TASTE_MUGGLE_POST_PATTERN.test(command)) return false;
  return TASTE_PUBLISH_COMMAND_PATTERN.test(command) || TASTE_PUBLISH_API_PATTERN.test(command);
}

function readBodyFile(bodyFilePath: string, cwd: string): string | undefined {
  if (!isLiteralPath(bodyFilePath)) return undefined;
  try {
    return fs.readFileSync(path.resolve(cwd, bodyFilePath), "utf-8").slice(0, TASTE_CHECK_ARTIFACT_MAX_CHARACTERS * 2);
  } catch {
    return undefined;
  }
}

/**
 * The text a publishing command published: its title, body and notes flags, a body here-document, and the files its
 * body flags name, in that order.
 * @param command - The command line.
 * @param cwd - Its working directory.
 * @returns The text, or undefined when it published none or Muggle rendered it.
 */
export function readPublishedText(command: string, cwd: string): string | undefined {
  if (!isPublishingCommand(command)) return undefined;
  const heredocBodies = [...command.matchAll(new RegExp(TASTE_HEREDOC_PATTERN.source, TASTE_HEREDOC_PATTERN.flags))].map(
    (match) => match[3] ?? "",
  );
  const flagTexts = collectMatches(command, TASTE_PUBLISH_TEXT_FLAG_PATTERN).filter((flagText) => !flagText.startsWith("$("));
  const fileTexts = collectMatches(command, TASTE_PUBLISH_FILE_FLAG_PATTERN).flatMap((bodyFilePath) => {
    const bodyText = readBodyFile(bodyFilePath, cwd);
    return bodyText === undefined ? [] : [bodyText];
  });
  const publishedText = [...flagTexts, ...heredocBodies, ...fileTexts].join("\n\n").trim();
  if (!publishedText || TASTE_MUGGLE_POST_MARKER_PATTERN.test(publishedText)) return undefined;
  return publishedText;
}
