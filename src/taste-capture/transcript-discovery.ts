/**
 * Finds the session transcripts that hold something unread.
 */

import { readdirSync, statSync } from "fs";
import { join } from "path";
import type { TranscriptFile, TranscriptPosition } from "./types.js";

// Claude names a project's transcript directory after its working directory with every other character dashed.
function projectDirNameOf(workingDirectory: string): string {
  return workingDirectory.replace(/[^a-zA-Z0-9]/g, "-").toLowerCase();
}

function directoryNames(directory: string): string[] {
  try {
    return readdirSync(directory);
  } catch {
    return [];
  }
}

/**
 * Session transcripts (`<projects>/<project>/<session>.jsonl`, never subagent ones) modified after the
 * opt-in and longer than their position, least recently modified first.
 * @param skippedWorkingDirectory - Sessions run from here are capture's own and are left out.
 */
export function listUnreadTranscripts(
  claudeProjectsDir: string,
  skippedWorkingDirectory: string,
  captureSinceMs: number,
  positions: Record<string, TranscriptPosition>,
): TranscriptFile[] {
  const skippedProjectDirName = projectDirNameOf(skippedWorkingDirectory);
  const unreadTranscripts: TranscriptFile[] = [];
  for (const projectDirName of directoryNames(claudeProjectsDir)) {
    if (projectDirName.toLowerCase() === skippedProjectDirName) continue;
    const projectDirectory = join(claudeProjectsDir, projectDirName);
    for (const fileName of directoryNames(projectDirectory)) {
      if (!fileName.endsWith(".jsonl")) continue;
      const transcriptPath = join(projectDirectory, fileName);
      try {
        const fileStats = statSync(transcriptPath);
        if (!fileStats.isFile() || fileStats.mtimeMs < captureSinceMs) continue;
        if (fileStats.size <= (positions[transcriptPath]?.offsetBytes ?? 0)) continue;
        unreadTranscripts.push({ transcriptPath: transcriptPath, sizeBytes: fileStats.size, modifiedAtMs: fileStats.mtimeMs });
      } catch {
        // Removed between the listing and the stat.
      }
    }
  }
  return unreadTranscripts.sort((earlier, later) => earlier.modifiedAtMs - later.modifiedAtMs);
}
