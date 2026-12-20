/**
 * Local store of the user's custom discipline definitions (`~/.muggle-ai/taste/disciplines.json`), beside the profile.
 */

import * as fs from "fs";
import * as path from "path";

import { getTasteCustomDisciplinesPath } from "./taste-paths.js";
import type { ITasteCustomDiscipline, ITasteCustomDisciplineFile } from "./types.js";

function isStoredCustomDiscipline(candidate: unknown): candidate is ITasteCustomDiscipline {
  const fields = candidate as Partial<ITasteCustomDiscipline> | null;
  return (
    typeof fields === "object" &&
    fields !== null &&
    typeof fields.id === "string" &&
    typeof fields.name === "string" &&
    typeof fields.coversLine === "string" &&
    typeof fields.createdAt === "string" &&
    typeof fields.updatedAt === "string"
  );
}

/**
 * Read the custom disciplines file. A definition missing a field is not read.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The stored definitions with the file's times; an empty list when the file is missing or unreadable.
 */
export function readTasteCustomDisciplineFile(dataDirOverride?: string): ITasteCustomDisciplineFile {
  try {
    const storedFile = JSON.parse(
      fs.readFileSync(getTasteCustomDisciplinesPath(dataDirOverride), "utf-8"),
    ) as Partial<ITasteCustomDisciplineFile>;
    return {
      ...(storedFile.createdAt === undefined ? {} : { createdAt: storedFile.createdAt }),
      ...(storedFile.updatedAt === undefined ? {} : { updatedAt: storedFile.updatedAt }),
      customDisciplines: Array.isArray(storedFile.customDisciplines)
        ? storedFile.customDisciplines.filter(isStoredCustomDiscipline)
        : [],
    };
  } catch {
    return { customDisciplines: [] };
  }
}

/**
 * Write the custom disciplines file whole.
 * @param customDisciplineFile - The definitions and the file's times.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 */
export function writeTasteCustomDisciplineFile(customDisciplineFile: ITasteCustomDisciplineFile, dataDirOverride?: string): void {
  const filePath = getTasteCustomDisciplinesPath(dataDirOverride);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(customDisciplineFile, null, 2)}\n`, "utf-8");
}
