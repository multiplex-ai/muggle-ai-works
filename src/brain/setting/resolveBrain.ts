import { lstatSync, statSync } from "fs";
import { homedir } from "os";
import { isAbsolute, join, relative, sep } from "path";
import { getDataDir } from "../../../packages/mcps/src/shared/data-dir.js";
import { isUnsafePathSegment } from "../map/brainPath.js";
import { describeNewBrain, readBrainSetting } from "./brainStore.js";
import { readInstructionPlace } from "./instructionLine.js";
import { parseBrainLocation } from "./location.js";
import { findWorkingTreeRoot, ownerOfRepositoryKey, resolveRepositoryKey } from "./repositoryKey.js";
import {
  BrainKind,
  BrainResolutionStatus,
  BrainRule,
  type BrainChoice,
  type BrainConnection,
  type BrainLocation,
  type BrainResolution,
  type BrainSetting,
  type LocationContext,
  type ResolveBrainRequest,
} from "./types.js";

/** Whether a folder, existing or not, is in a working tree by its path, with no link or git directory on the way. */
export function isInsideWorkingTree(workingTreeRoot: string, folder: string): boolean {
  const relativePath = relative(workingTreeRoot, folder);
  if (isAbsolute(relativePath)) return false;
  let component = workingTreeRoot;
  for (const segment of relativePath.split(sep).filter(Boolean)) {
    if (isUnsafePathSegment(segment)) return false;
    component = join(component, segment);
    try {
      // A link checked into the repository could lead anywhere.
      if (lstatSync(component).isSymbolicLink()) return false;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return false;
    }
  }
  return true;
}

function isReachable(brain: BrainConnection, workingTreeRoot: string | undefined): boolean {
  // A git brain's reachability is known only once it is fetched.
  if (brain.kind === BrainKind.Git) return true;
  try {
    return statSync(brain.location).isDirectory();
  } catch {
    // A folder of this repository that does not exist yet is created on first write, not out of reach.
    return workingTreeRoot !== undefined && isInsideWorkingTree(workingTreeRoot, brain.location);
  }
}

const isSamePlace = (choice: BrainChoice | undefined, place: BrainLocation, context: LocationContext): choice is BrainConnection =>
  choice !== undefined &&
  choice.kind === place.kind &&
  parseBrainLocation(choice.location, context)?.identity === place.identity;

/** The saved details of a place, this repository's own first. Having them is no reason to open it. */
export function findSavedDetails(
  setting: BrainSetting,
  repositoryKey: string | undefined,
  place: BrainLocation,
  context: LocationContext,
): BrainConnection | undefined {
  const ownChoice = repositoryKey === undefined ? undefined : setting.repositories[repositoryKey];
  return [ownChoice, setting.default, ...Object.values(setting.repositories)].find(
    (choice): choice is BrainConnection => isSamePlace(choice, place, context),
  );
}

function belongsToRepository(place: BrainLocation, repositoryKey: string | undefined, workingTreeRoot: string | undefined): boolean {
  if (place.kind === BrainKind.Folder) return workingTreeRoot !== undefined && isInsideWorkingTree(workingTreeRoot, place.location);
  const owner = ownerOfRepositoryKey(place.identity);
  return owner !== undefined && repositoryKey !== undefined && owner === ownerOfRepositoryKey(repositoryKey);
}

/** The brain for the repository containing `cwd`, and the rule that decided it; an unconfirmed location is never opened. */
export function resolveBrain(request: ResolveBrainRequest): BrainResolution {
  const workingTreeRoot = findWorkingTreeRoot(request.cwd);
  const repositoryKey = resolveRepositoryKey(request.cwd);
  const setting = readBrainSetting(request.dataDir ?? getDataDir());
  const ownChoice = repositoryKey === undefined ? undefined : setting.repositories[repositoryKey];
  const context: LocationContext = {
    baseDirectory: workingTreeRoot ?? request.cwd,
    homeDirectory: request.homeDirectory ?? homedir(),
    platform: process.platform,
  };

  const toResolution = (rule: BrainRule, brain: BrainConnection): BrainResolution => ({
    status: isReachable(brain, workingTreeRoot) ? BrainResolutionStatus.Ready : BrainResolutionStatus.Unreachable,
    rule: rule,
    brain: brain,
  });
  const fromInstructions = (rule: BrainRule, namedPlace: string): BrainResolution => {
    const place = parseBrainLocation(namedPlace, context);
    if (!place) return { status: BrainResolutionStatus.Unconfirmed, rule: rule, namedPlace: namedPlace };
    const candidate = findSavedDetails(setting, repositoryKey, place, context) ?? describeNewBrain(place);
    // A brain saved for another repository is not trusted here: this one could be using its name to have it read.
    const isTrusted = isSamePlace(ownChoice ?? setting.default, place, context) || belongsToRepository(place, repositoryKey, workingTreeRoot);
    return isTrusted
      ? toResolution(rule, candidate)
      : { status: BrainResolutionStatus.Unconfirmed, rule: rule, namedPlace: namedPlace, candidate: candidate };
  };
  const fromSetting = (rule: BrainRule, choice: BrainChoice): BrainResolution =>
    choice.kind === BrainKind.None ? { status: BrainResolutionStatus.None, rule: rule } : toResolution(rule, choice);

  const ownResolution = ownChoice && fromSetting(BrainRule.PersonalRepository, ownChoice);
  // The user's own answer for this repository also settles a location they never confirmed.
  const unlessDeclined = (named: BrainResolution): BrainResolution =>
    named.status === BrainResolutionStatus.Unconfirmed ? (ownResolution ?? named) : named;

  const instructionPlace = workingTreeRoot === undefined ? undefined : readInstructionPlace(workingTreeRoot);
  if (instructionPlace !== undefined) return unlessDeclined(fromInstructions(BrainRule.InstructionLine, instructionPlace));
  if (request.namedPlace !== undefined) return unlessDeclined(fromInstructions(BrainRule.NamedInInstructions, request.namedPlace));
  if (ownResolution) return ownResolution;
  if (setting.default) return fromSetting(BrainRule.PersonalDefault, setting.default);
  return { status: BrainResolutionStatus.None, rule: BrainRule.NoSetting };
}
