import { readdirSync, statSync } from "fs";
import { join } from "path";
import { CODEX_ROLLOUT_FILE_PATTERN } from "../constants.js";
import { HarnessKind, type SessionHubPaths, type SourceSessionFile } from "../types.js";

function childNames(dir: string, isDirectoryWanted: boolean): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() === isDirectoryWanted)
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

function sourceFile(harness: HarnessKind, path: string): SourceSessionFile {
  const stats = statSync(path);
  return { harness: harness, path: path, size: stats.size, modifiedMs: stats.mtimeMs };
}

function claudeSessionFiles(claudeProjectsDir: string): SourceSessionFile[] {
  // Only a project folder's own session files; sub-agent runs sit in nested folders and are not collected.
  return childNames(claudeProjectsDir, true).flatMap((projectDir) =>
    childNames(join(claudeProjectsDir, projectDir), false)
      .filter((fileName) => fileName.endsWith(".jsonl"))
      .map((fileName) => sourceFile(HarnessKind.ClaudeCode, join(claudeProjectsDir, projectDir, fileName))),
  );
}

function codexSessionFiles(codexSessionsDir: string): SourceSessionFile[] {
  return childNames(codexSessionsDir, true).flatMap((year) =>
    childNames(join(codexSessionsDir, year), true).flatMap((month) =>
      childNames(join(codexSessionsDir, year, month), true).flatMap((day) =>
        childNames(join(codexSessionsDir, year, month, day), false)
          .filter((fileName) => CODEX_ROLLOUT_FILE_PATTERN.test(fileName))
          .map((fileName) => sourceFile(HarnessKind.Codex, join(codexSessionsDir, year, month, day, fileName))),
      ),
    ),
  );
}

/** Every Claude Code and Codex session file on this machine, with the size and time a pass compares to skip it. */
export function listSourceSessionFiles(paths: SessionHubPaths): SourceSessionFile[] {
  return [...claudeSessionFiles(paths.claudeProjectsDir), ...codexSessionFiles(paths.codexSessionsDir)];
}
