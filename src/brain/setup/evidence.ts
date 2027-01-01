import { lstatSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { PRS_FILE_NAME } from "../../pr-watch/constants.js";
import { readSlotPr, readSlotText } from "../../pr-watch/slotFiles.js";
import { normalizeBrainPath } from "../map/brainPath.js";
import { BRAIN_MAP_FILE_NAME } from "../map/constants.js";
import { outlineKnowledgeBase } from "../map/outline.js";
import { BrainSection } from "../map/types.js";
import { describeNewBrain } from "../setting/brainStore.js";
import { readInstructionPlace } from "../setting/instructionLine.js";
import { isNetworkPath, parseBrainLocation, parseGitLocation } from "../setting/location.js";
import { findMainWorkingTreeRoot, findWorkingTreeRoot, readOriginUrl, resolveRepositoryKey } from "../setting/repositoryKey.js";
import { isInsideWorkingTree } from "../setting/workingTree.js";
import { BrainKind, type BrainConnection, type BrainLocation } from "../setting/types.js";
import {
  CHANGE_REQUEST_URL,
  DESIGN_DOC_LINE,
  DESIGN_SLOT_SUFFIX,
  DOCS_FOLDER_NAME,
  EVIDENCE_DETAILS,
  SESSIONS_PATH_SEGMENTS,
  SLOT_STATE_FILE_NAME,
} from "./constants.js";
import { matchSectionFolders } from "./draftMap.js";
import { EvidenceSource, type SetupDeps, type SetupEvidence } from "./types.js";

const toEvidence = (source: EvidenceSource, brain: BrainConnection, isForThisRepositoryOnly = false): SetupEvidence => ({
  source: source,
  detail: EVIDENCE_DETAILS[source],
  brain: brain,
  isForThisRepositoryOnly: isForThisRepositoryOnly,
});

function listDesignSlots(dataDir: string): string[] {
  const sessionsDir = join(dataDir, ...SESSIONS_PATH_SEGMENTS);
  let slotNames: string[];
  try {
    slotNames = readdirSync(sessionsDir).filter((name) => name.endsWith(DESIGN_SLOT_SUFFIX));
  } catch {
    return [];
  }
  return slotNames
    .flatMap((name) => {
      const slotPath = join(sessionsDir, name);
      try {
        return [{ slotPath: slotPath, modifiedMs: statSync(join(slotPath, PRS_FILE_NAME)).mtimeMs }];
      } catch {
        return [];
      }
    })
    .sort((left, right) => right.modifiedMs - left.modifiedMs)
    .map((slot) => slot.slotPath);
}

// A pull request names its repository over https; git may be signed in over ssh only, as the origin on that host shows.
function asOriginReaches(repositoryUrl: string, originUrl: string | undefined): BrainLocation | undefined {
  const overHttps = parseGitLocation(repositoryUrl);
  const origin = originUrl ? parseGitLocation(originUrl) : undefined;
  if (!overHttps || !origin || origin.location.startsWith("https:")) return overHttps;
  const host = overHttps.identity.split("/")[0];
  if (origin.identity.split("/")[0] !== host) return overHttps;
  return parseGitLocation(`git@${host}:${new URL(overHttps.location).pathname.slice(1)}.git`);
}

function findEarlierDesigns(deps: SetupDeps, originUrl: string | undefined): SetupEvidence[] {
  const ownRepositoryKey = resolveRepositoryKey(deps.cwd);
  const found = new Map<string, SetupEvidence>();
  for (const slotPath of listDesignSlots(deps.dataDir)) {
    const url = readSlotPr(slotPath)?.url;
    const repositoryUrl = typeof url === "string" ? CHANGE_REQUEST_URL.exec(url)?.[1] : undefined;
    const place = repositoryUrl ? asOriginReaches(repositoryUrl, originUrl) : undefined;
    // A design kept in the repository being changed is what happens without a brain, not evidence of one.
    if (!place || place.identity === ownRepositoryKey || found.has(place.identity)) continue;
    const designPath = normalizeBrainPath(DESIGN_DOC_LINE.exec(readSlotText(join(slotPath, SLOT_STATE_FILE_NAME)))?.[1] ?? "");
    const sections = designPath?.includes("/") ? { [BrainSection.Designs]: designPath.slice(0, designPath.lastIndexOf("/")) } : {};
    found.set(place.identity, toEvidence(EvidenceSource.EarlierDesigns, { ...describeNewBrain(place), sections: sections }));
  }
  return [...found.values()];
}

function findOwnDocs(deps: SetupDeps, originUrl: string | undefined): SetupEvidence[] {
  const workingTreeRoot = findWorkingTreeRoot(deps.cwd);
  const mainRoot = findMainWorkingTreeRoot(deps.cwd);
  if (workingTreeRoot === undefined || mainRoot === undefined) return [];
  const docsPath = join(workingTreeRoot, DOCS_FOLDER_NAME);
  let matches: Partial<Record<BrainSection, string>>;
  try {
    if (!lstatSync(docsPath).isDirectory()) return [];
    matches = matchSectionFolders(outlineKnowledgeBase(docsPath));
  } catch {
    return [];
  }
  const origin = originUrl ? parseGitLocation(originUrl) : undefined;
  const prefix = origin ? `${DOCS_FOLDER_NAME}/` : "";
  const place = origin ?? { kind: BrainKind.Folder as const, location: join(mainRoot, DOCS_FOLDER_NAME) };
  const sections = Object.fromEntries(Object.values(BrainSection).map((section) => [section, `${prefix}${matches[section] ?? section}`]));
  return [
    toEvidence(
      EvidenceSource.RepositoryDocs,
      { ...describeNewBrain(place), mapPath: `${prefix}${BRAIN_MAP_FILE_NAME}`, sections: sections },
      true,
    ),
  ];
}

/** Places the user's knowledge may already be, likeliest first. Opens only this repository and Muggle's own session records. */
export function gatherEvidence(deps: SetupDeps): SetupEvidence[] {
  const workingTreeRoot = findWorkingTreeRoot(deps.cwd);
  const mainRoot = findMainWorkingTreeRoot(deps.cwd);
  const originUrl = readOriginUrl(deps.cwd);
  const namedPlace = workingTreeRoot === undefined ? undefined : readInstructionPlace(workingTreeRoot);
  const named =
    namedPlace === undefined
      ? undefined
      : parseBrainLocation(namedPlace, {
          baseDirectory: mainRoot ?? deps.cwd,
          homeDirectory: deps.homeDirectory,
          platform: process.platform,
        });
  // Judged by its path alone: a folder elsewhere was named by the repository, not by the user, and is not opened.
  const isOwnPlace =
    named?.kind === BrainKind.Git
      ? named.identity === resolveRepositoryKey(deps.cwd)
      : named !== undefined && mainRoot !== undefined && isInsideWorkingTree(mainRoot, named.location);
  // Suggesting a network path would invite a sign-in to a host the repository chose.
  const isSuggested = named !== undefined && (isOwnPlace || !(isNetworkPath(namedPlace ?? "") || isNetworkPath(named.location)));
  return [
    ...(isSuggested ? [toEvidence(EvidenceSource.RepositoryInstructions, describeNewBrain(named), isOwnPlace)] : []),
    ...findEarlierDesigns(deps, originUrl),
    ...findOwnDocs(deps, originUrl),
  ];
}
