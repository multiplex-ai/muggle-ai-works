/**
 * Local store of every section's fold point (`~/.muggle-ai/taste/fold-state.json`), beside the profile. Never uploaded.
 */

import * as fs from "fs";
import * as path from "path";

import { isIsoTime } from "./taste-iso-time.js";
import { getTasteFoldStatePath } from "./taste-paths.js";
import type { ITasteFoldState, TasteFoldPoints } from "./types.js";

function pickStoredFoldPoints(storedFoldPoints: unknown): TasteFoldPoints {
  if (typeof storedFoldPoints !== "object" || storedFoldPoints === null) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(storedFoldPoints as Record<string, unknown>).filter((foldPointEntry): foldPointEntry is [string, string] =>
      isIsoTime(foldPointEntry[1]),
    ),
  );
}

/**
 * Read the fold state. A fold point that is not a time is not read.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The fold points with the file's times, or undefined when no write has recorded any or the file is unreadable.
 */
export function readTasteFoldState(dataDirOverride?: string): ITasteFoldState | undefined {
  try {
    const storedState = JSON.parse(fs.readFileSync(getTasteFoldStatePath(dataDirOverride), "utf-8")) as Partial<ITasteFoldState>;
    return {
      ...(storedState.createdAt === undefined ? {} : { createdAt: storedState.createdAt }),
      ...(storedState.updatedAt === undefined ? {} : { updatedAt: storedState.updatedAt }),
      foldPoints: pickStoredFoldPoints(storedState.foldPoints),
    };
  } catch {
    return undefined;
  }
}

/**
 * Write the fold state whole.
 * @param foldState - Every section's fold point and the file's times.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 */
export function writeTasteFoldState(foldState: ITasteFoldState, dataDirOverride?: string): void {
  const foldStatePath = getTasteFoldStatePath(dataDirOverride);
  fs.mkdirSync(path.dirname(foldStatePath), { recursive: true });
  fs.writeFileSync(foldStatePath, `${JSON.stringify(foldState, null, 2)}\n`, "utf-8");
}

/**
 * Remove the fold state file, so every section starts again from the beginning of the journal.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 */
export function clearTasteFoldState(dataDirOverride?: string): void {
  fs.rmSync(getTasteFoldStatePath(dataDirOverride), { force: true });
}
