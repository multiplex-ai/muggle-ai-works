/**
 * Local store of the distilled taste profile (`~/.muggle-ai/taste/profile.json`), the source of truth.
 */

import * as fs from "fs";
import * as path from "path";

import { TASTE_DEFAULT_DISCIPLINE } from "./constants.js";
import { getTasteProfilePath } from "./taste-paths.js";
import { isSectionIdentityResolved, resolveSectionPreferenceIdentity } from "./taste-preference-identity.js";
import type { ITasteProfile, ITasteProfileSectionUpdate, ITasteSection } from "./types.js";

/**
 * A profile with no sections.
 * @returns `{ userSection: null, projectSections: {} }`.
 */
export function createEmptyTasteProfile(): ITasteProfile {
  return { userSection: null, projectSections: {} };
}

/**
 * Whether a profile holds no section at all.
 * @param tasteProfile - The profile to inspect.
 * @returns True when there is neither a user-wide nor any project section.
 */
export function isTasteProfileEmpty(tasteProfile: ITasteProfile): boolean {
  return tasteProfile.userSection === null && Object.keys(tasteProfile.projectSections).length === 0;
}

function resolveSectionDisciplines(storedSection: ITasteSection): ITasteSection {
  return {
    ...storedSection,
    preferences: storedSection.preferences.map((storedPreference) => ({
      ...storedPreference,
      discipline: storedPreference.discipline ?? TASTE_DEFAULT_DISCIPLINE,
    })),
  };
}

function listProfileSections(tasteProfile: ITasteProfile): ITasteSection[] {
  return [...(tasteProfile.userSection ? [tasteProfile.userSection] : []), ...Object.values(tasteProfile.projectSections)];
}

function resolveProfileIdentity(tasteProfile: ITasteProfile): ITasteProfile {
  return {
    userSection: tasteProfile.userSection ? resolveSectionPreferenceIdentity(tasteProfile.userSection) : null,
    projectSections: Object.fromEntries(
      Object.entries(tasteProfile.projectSections).map(([projectId, projectSection]) => [
        projectId,
        resolveSectionPreferenceIdentity(projectSection),
      ]),
    ),
  };
}

function writeTasteProfile(tasteProfile: ITasteProfile, dataDirOverride?: string): void {
  const profilePath = getTasteProfilePath(dataDirOverride);
  fs.mkdirSync(path.dirname(profilePath), { recursive: true });
  fs.writeFileSync(profilePath, `${JSON.stringify(resolveProfileIdentity(tasteProfile), null, 2)}\n`, "utf-8");
}

/**
 * Read the local profile, resolving a preference stored without a discipline to WebUi. A preference stored without
 * an id or a first-seen time gets one, and the file is rewritten with it so the id stays the same on every read.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The stored profile, or an empty one when the file is missing or unreadable.
 */
export function readTasteProfile(dataDirOverride?: string): ITasteProfile {
  const profilePath = getTasteProfilePath(dataDirOverride);
  try {
    if (!fs.existsSync(profilePath)) {
      return createEmptyTasteProfile();
    }
    const storedProfile = JSON.parse(fs.readFileSync(profilePath, "utf-8")) as Partial<ITasteProfile>;
    const resolvedProfile: ITasteProfile = {
      userSection: storedProfile.userSection ? resolveSectionDisciplines(storedProfile.userSection) : null,
      projectSections: Object.fromEntries(
        Object.entries(storedProfile.projectSections ?? {}).map(([projectId, projectSection]) => [
          projectId,
          resolveSectionDisciplines(projectSection),
        ]),
      ),
    };
    if (listProfileSections(resolvedProfile).every(isSectionIdentityResolved)) {
      return resolvedProfile;
    }
    const identifiedProfile = resolveProfileIdentity(resolvedProfile);
    try {
      writeTasteProfile(identifiedProfile, dataDirOverride);
    } catch {
      // Ids derive from content, so an unwritable file still yields the same ids on the next read.
    }
    return identifiedProfile;
  } catch {
    return createEmptyTasteProfile();
  }
}

/**
 * Replace each section the update names and keep the others, as the backend's PUT does. Every preference written
 * carries an id and a first-seen time; ids already present are kept.
 * @param sectionUpdate - Sections to replace.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The profile as written.
 */
export function writeTasteProfileSections(
  sectionUpdate: ITasteProfileSectionUpdate,
  dataDirOverride?: string,
): ITasteProfile {
  const storedProfile = readTasteProfile(dataDirOverride);
  const updatedProfile: ITasteProfile = {
    userSection: sectionUpdate.userSection ?? storedProfile.userSection,
    projectSections: { ...storedProfile.projectSections, ...(sectionUpdate.projectSections ?? {}) },
  };
  writeTasteProfile(updatedProfile, dataDirOverride);
  return updatedProfile;
}

/**
 * Remove the whole local profile, or only one project's section.
 * @param projectId - When given, only this project's section is removed.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The profile left on disk (empty after a full clear).
 */
export function clearTasteProfile(projectId?: string, dataDirOverride?: string): ITasteProfile {
  if (projectId === undefined) {
    fs.rmSync(getTasteProfilePath(dataDirOverride), { force: true });
    return createEmptyTasteProfile();
  }

  const storedProfile = readTasteProfile(dataDirOverride);
  const remainingProjectSections = { ...storedProfile.projectSections };
  delete remainingProjectSections[projectId];
  const remainingProfile: ITasteProfile = {
    userSection: storedProfile.userSection,
    projectSections: remainingProjectSections,
  };
  writeTasteProfile(remainingProfile, dataDirOverride);
  return remainingProfile;
}
