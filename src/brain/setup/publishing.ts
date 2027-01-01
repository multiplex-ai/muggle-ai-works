import { defaultSkipProbes } from "../../e2e-skip/probes.js";
import { readBrainSetting } from "../setting/brainStore.js";
import { findMainWorkingTreeRoot, readOriginUrl, repositoryKeyOfRemote, resolveRepositoryKey } from "../setting/repositoryKey.js";
import { isSamePlace } from "../setting/resolveBrain.js";
import type { BrainConnection, BrainLocation } from "../setting/types.js";
import { checkPublishTarget } from "../visibility/repositoryVisibility.js";
import { RepositoryVisibility } from "../visibility/types.js";
import { canonicalPath } from "./access.js";
import { PUBLIC_REPOSITORY_WARNING, UNCHECKED_REPOSITORY_WARNING } from "./constants.js";
import type { InspectedPlace, PublishingRisk, SetupDeps } from "./types.js";

/** Whether a folder, existing or not, is in the repository containing `cwd`, in any of its working trees, links followed. */
export function isInCurrentRepository(folder: string, cwd: string): boolean {
  const mainRoot = findMainWorkingTreeRoot(canonicalPath(folder));
  return mainRoot !== undefined && mainRoot === findMainWorkingTreeRoot(cwd);
}

/** The risk of writing to the repository a key names; undefined when its host says it is not public. */
export function findRepositoryPublishingRisk(repositoryKey: string | undefined, displayName: string, deps: SetupDeps): PublishingRisk | undefined {
  const target = checkPublishTarget(repositoryKey ?? "", deps);
  if (!target.isTreatedAsPublic) return undefined;
  const isKnownPublic = target.visibility === RepositoryVisibility.Public;
  const message = isKnownPublic ? PUBLIC_REPOSITORY_WARNING : UNCHECKED_REPOSITORY_WARNING;
  return { isKnownPublic: isKnownPublic, warning: message.replace("{repository}", () => displayName) };
}

/** The risk of writing to a folder, existing or not, from the repository it is in. */
export function findFolderPublishingRisk(folder: string, deps: SetupDeps): PublishingRisk | undefined {
  const directory = canonicalPath(folder);
  const mainRoot = findMainWorkingTreeRoot(directory);
  if (mainRoot === undefined) return undefined;
  const originUrl = readOriginUrl(directory);
  // A repository that was never connected to a host is published nowhere.
  if (!originUrl && defaultSkipProbes.runGit(["remote"], mainRoot)?.trim() === "") return undefined;
  const repositoryKey = originUrl ? repositoryKeyOfRemote(originUrl) : undefined;
  return findRepositoryPublishingRisk(repositoryKey, repositoryKey ?? mainRoot, deps);
}

/** This place as already saved for the same use: this repository alone, or every one. */
export function findSavedForSameUse(place: BrainLocation, isForThisRepository: boolean, deps: SetupDeps): BrainConnection | undefined {
  const setting = readBrainSetting(deps.dataDir);
  const repositoryKey = resolveRepositoryKey(deps.cwd);
  const saved = isForThisRepository ? (repositoryKey === undefined ? undefined : setting.repositories[repositoryKey]) : setting.default;
  const context = { baseDirectory: deps.cwd, homeDirectory: deps.homeDirectory, platform: process.platform };
  return isSamePlace(saved, place, context) ? saved : undefined;
}

/**
 * The warning the user must accept before a place is saved. One already saved for the same use asks again only when its
 * host says it is public and that was never accepted.
 */
export function findUnacceptedWarning({ place, publishingRisk }: InspectedPlace, isForThisRepository: boolean, deps: SetupDeps): string | undefined {
  if (!publishingRisk) return undefined;
  const saved = findSavedForSameUse(place, isForThisRepository, deps);
  return saved && (saved.isPublicAccepted || !publishingRisk.isKnownPublic) ? undefined : publishingRisk.warning;
}
