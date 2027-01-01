import { mkdirSync, readdirSync, writeFileSync } from "fs";
import { join } from "path";
import { formatBrainMap } from "./brainMap.js";
import { BRAIN_MAP_FILE_NAME, STARTER_PLACES, STARTER_WRITING_RULES, SYSTEM_LITTER_FILE_NAMES } from "./constants.js";
import { StarterOutcome } from "./types.js";

function listExisting(folder: string): string[] | StarterOutcome.NotAFolder {
  try {
    return readdirSync(folder);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return [];
    if (code === "ENOTDIR") return StarterOutcome.NotAFolder;
    throw error;
  }
}

/**
 * Creates a brain's map and sections, only in a folder that is new or empty.
 * @throws When the folder cannot be read or written.
 */
export function layOutStarter(folder: string, name: string): StarterOutcome {
  const existing = listExisting(folder);
  if (existing === StarterOutcome.NotAFolder) return existing;
  if (existing.some((entryName) => !SYSTEM_LITTER_FILE_NAMES.has(entryName))) return StarterOutcome.NotEmpty;
  for (const place of STARTER_PLACES) mkdirSync(join(folder, place.path), { recursive: true });
  const map = { name: name, places: [...STARTER_PLACES], writingRules: [...STARTER_WRITING_RULES] };
  // Exclusive, so a file that appeared since the check is never replaced.
  writeFileSync(join(folder, BRAIN_MAP_FILE_NAME), formatBrainMap(map), { flag: "wx" });
  return StarterOutcome.Created;
}
