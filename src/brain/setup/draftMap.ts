import { STARTER_PLACES, STARTER_WRITING_RULES } from "../map/constants.js";
import { BrainSection, type BrainMap, type KnowledgeBaseOutline } from "../map/types.js";
import { SECTION_FOLDER_NAMES } from "./constants.js";

const depthOf = (path: string): number => path.split("/").length;

/** Each section's folder by name, the shallowest match winning; a section without one is absent. */
export function matchSectionFolders(outline: KnowledgeBaseOutline): Partial<Record<BrainSection, string>> {
  const byDepth = [...outline.folders].sort((left, right) => depthOf(left.path) - depthOf(right.path));
  const matches: Partial<Record<BrainSection, string>> = {};
  for (const section of Object.values(BrainSection)) {
    const match = byDepth.find((folder) => SECTION_FOLDER_NAMES[section].has(folder.path.split("/").pop()?.toLowerCase() ?? ""));
    if (match) matches[section] = match.path;
  }
  return matches;
}

/** A map of a knowledge base as it stands, for the user to approve. */
export function draftBrainMap(name: string, outline: KnowledgeBaseOutline): BrainMap {
  const matches = matchSectionFolders(outline);
  const sections = STARTER_PLACES.map((place) => ({ ...place, path: matches[place.path as BrainSection] ?? place.path }));
  const sectionPaths = new Set(sections.map((section) => section.path));
  const otherPlaces = outline.folders
    .filter((folder) => folder.path !== "." && depthOf(folder.path) === 1 && !sectionPaths.has(folder.path))
    .map((folder) => ({ label: folder.path, path: folder.path, holds: "" }));
  return { name: name, places: [...sections, ...otherPlaces], writingRules: [...STARTER_WRITING_RULES] };
}
