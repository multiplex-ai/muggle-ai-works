import { mkdirSync, readFileSync } from "fs";
import { basename, isAbsolute, join } from "path";
import { getDataDir } from "../../../packages/mcps/src/shared/data-dir.js";
import { withFileLock } from "../../guardrails/store/fileLock.js";
import { normalizeBrainPath } from "../map/brainPath.js";
import { BRAIN_MAP_FILE_NAME } from "../map/constants.js";
import { BrainSection } from "../map/types.js";
import { BRAIN_SETTING_FILE_NAME, BRAIN_SETTING_LOCK_WAIT_MS, BRAIN_SETTING_VERSION } from "./constants.js";
import { parseGitLocation } from "./location.js";
import { BrainEditors, BrainKind, type BrainChoice, type BrainConnection, type BrainLocation, type BrainSetting } from "./types.js";
import { writeJsonAtomically } from "./writeJsonAtomically.js";

const asRecord = (candidate: unknown): Record<string, unknown> =>
  candidate !== null && typeof candidate === "object" && !Array.isArray(candidate) ? (candidate as Record<string, unknown>) : {};

/** A brain nobody has described yet: default map and sections, and others assumed able to edit it. */
export function describeNewBrain(place: Pick<BrainLocation, "kind" | "location">): BrainConnection {
  const lastSegment = place.kind === BrainKind.Git ? place.location.split(/[/:]/).pop()?.replace(/\.git$/i, "") : basename(place.location);
  return {
    kind: place.kind,
    location: place.location,
    name: lastSegment || place.location,
    mapPath: BRAIN_MAP_FILE_NAME,
    sections: {},
    editors: BrainEditors.Shared,
  };
}

function readPlace(fields: Record<string, unknown>): Pick<BrainLocation, "kind" | "location"> | undefined {
  if (typeof fields.location !== "string") return undefined;
  if (fields.kind === BrainKind.Git) return parseGitLocation(fields.location);
  return fields.kind === BrainKind.Folder && isAbsolute(fields.location) ? { kind: fields.kind, location: fields.location } : undefined;
}

// Read field by field, so one hand-edited value cannot crash a lookup.
function toBrainChoice(candidate: unknown): BrainChoice | undefined {
  const fields = asRecord(candidate);
  if (fields.kind === BrainKind.None) return { kind: BrainKind.None };
  const place = readPlace(fields);
  if (!place) return undefined;
  const brain = describeNewBrain(place);
  const writtenSections = asRecord(fields.sections);
  for (const section of Object.values(BrainSection)) {
    const writtenPath = writtenSections[section];
    const sectionPath = typeof writtenPath === "string" ? normalizeBrainPath(writtenPath) : undefined;
    if (sectionPath) brain.sections[section] = sectionPath;
  }
  return {
    ...brain,
    name: typeof fields.name === "string" && fields.name.trim() ? fields.name : brain.name,
    mapPath: (typeof fields.mapPath === "string" ? normalizeBrainPath(fields.mapPath) : undefined) ?? brain.mapPath,
    editors: Object.values(BrainEditors).find((editors) => editors === fields.editors) ?? brain.editors,
    ...(fields.isPublicAccepted === true ? { isPublicAccepted: true } : {}),
  };
}

function parseStore(text: string): Record<string, unknown> {
  try {
    return asRecord(JSON.parse(text.replace(/^\uFEFF/, "")));
  } catch {
    return {};
  }
}

function readStoreForUpdate(filePath: string): Record<string, unknown> {
  try {
    return parseStore(readFileSync(filePath, "utf8"));
  } catch (error) {
    // Any other failure may hide choices that are still there, which a write would erase.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

/** The stored choices; a missing, unreadable or corrupt file reads as none made. */
export function readBrainSetting(dataDir: string = getDataDir()): BrainSetting {
  let store: Record<string, unknown>;
  try {
    store = readStoreForUpdate(join(dataDir, BRAIN_SETTING_FILE_NAME));
  } catch {
    store = {};
  }
  const defaultChoice = toBrainChoice(store.default);
  const repositories = Object.entries(asRecord(store.repositories)).flatMap(([repositoryKey, candidate]) => {
    const choice = toBrainChoice(candidate);
    return choice ? [[repositoryKey, choice] as const] : [];
  });
  return { ...(defaultChoice ? { default: defaultChoice } : {}), repositories: Object.fromEntries(repositories) };
}

function updateStore(
  dataDir: string,
  choice: BrainChoice,
  update: (store: Record<string, unknown>, stored: BrainChoice) => Record<string, unknown>,
): void {
  const stored = toBrainChoice(choice);
  if (!stored) throw new Error("The brain's location must be an absolute folder or an https or ssh git URL.");
  mkdirSync(dataDir, { recursive: true });
  const filePath = join(dataDir, BRAIN_SETTING_FILE_NAME);
  const isWritten = withFileLock(`${filePath}.lock`, BRAIN_SETTING_LOCK_WAIT_MS, () => {
    writeJsonAtomically(filePath, { ...update(readStoreForUpdate(filePath), stored), version: BRAIN_SETTING_VERSION });
    return true;
  });
  if (!isWritten) throw new Error(`${filePath} is being written by another process. Try again.`);
}

/**
 * Stores the choice used by every repository without one of its own.
 * @throws When the location is unsupported or the store cannot be written.
 */
export function saveDefaultBrain(choice: BrainChoice, dataDir: string = getDataDir()): void {
  updateStore(dataDir, choice, (store, stored) => ({ ...store, default: stored }));
}

/**
 * Stores one repository's choice.
 * @throws When the location is unsupported or the store cannot be written.
 */
export function saveRepositoryBrain(repositoryKey: string, choice: BrainChoice, dataDir: string = getDataDir()): void {
  updateStore(dataDir, choice, (store, stored) => ({
    ...store,
    repositories: { ...asRecord(store.repositories), [repositoryKey]: stored },
  }));
}
