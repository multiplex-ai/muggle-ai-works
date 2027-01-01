import { existsSync, writeFileSync } from "fs";
import { join } from "path";
import { defaultSkipProbes } from "../../e2e-skip/probes.js";
import { locateGitDir } from "../../git-dir/gitDir.js";
import { findRefusedMapPaths, parseBrainMap, resolveSectionPaths } from "../map/brainMap.js";
import { BRAIN_MAP_FILE_NAME } from "../map/constants.js";
import { outlineKnowledgeBase } from "../map/outline.js";
import { layOutStarter } from "../map/starter.js";
import { StarterOutcome } from "../map/types.js";
import { describeNewBrain, readBrainSetting, saveDefaultBrain, saveRepositoryBrain } from "../setting/brainStore.js";
import { readInstructionPlace } from "../setting/instructionLine.js";
import { parseBrainLocation } from "../setting/location.js";
import { findWorkingTreeRoot, resolveRepositoryKey } from "../setting/repositoryKey.js";
import { findSavedDetails, resolveBrain } from "../setting/resolveBrain.js";
import { BrainKind, type BrainChoice, type BrainConnection, type BrainLocation, type LocationContext } from "../setting/types.js";
import { checkPublishTarget } from "../visibility/repositoryVisibility.js";
import { askPushPermission, canonicalPath, checkFolderAccess, holdsPath } from "./access.js";
import { ACCESS_PROBLEM_MESSAGES } from "./constants.js";
import { draftBrainMap } from "./draftMap.js";
import { gatherEvidence } from "./evidence.js";
import { findFolderPublishingRisk, findRepositoryPublishingRisk, findSavedForSameUse, findUnacceptedWarning, isInCurrentRepository } from "./publishing.js";
import {
  AccessProblem,
  ConnectOutcome,
  MapOutcome,
  PushPermission,
  type ConnectRefusal,
  type ConnectRequest,
  type ConnectResult,
  type ConnectSuccess,
  type InspectedPlace,
  type SetupDeps,
  type SetupEvidence,
} from "./types.js";

/** A refusal with its message. */
export function refuse(problem: AccessProblem, place = "", leftBehindPath?: string): ConnectRefusal {
  const message = ACCESS_PROBLEM_MESSAGES[problem].replace("{place}", () => place);
  return { outcome: ConnectOutcome.Refused, problem: problem, message: leftBehindPath ? `${message} ${leftBehindPath}` : message };
}

const contextOf = (deps: SetupDeps): LocationContext => ({
  baseDirectory: deps.cwd,
  homeDirectory: deps.homeDirectory,
  platform: process.platform,
});

function isInLinkedWorktree(folder: string, cwd: string): boolean {
  const gitLocation = locateGitDir(cwd, defaultSkipProbes.readTextFile);
  const workingTreeRoot = findWorkingTreeRoot(cwd);
  return gitLocation !== null && gitLocation.gitDir !== gitLocation.commonDir && workingTreeRoot !== undefined && holdsPath(workingTreeRoot, folder);
}

function isEvidenceOf({ brain }: SetupEvidence, place: BrainLocation, deps: SetupDeps): boolean {
  if (brain.kind !== place.kind) return false;
  // The evidence is compared as text: a repository may have named it, and following it could contact a host it chose.
  const evidenceIdentity = parseBrainLocation(brain.location, contextOf(deps))?.identity;
  if (evidenceIdentity === undefined || evidenceIdentity === place.identity) return evidenceIdentity !== undefined;
  return place.kind === BrainKind.Folder && evidenceIdentity === parseBrainLocation(canonicalPath(place.location), contextOf(deps))?.identity;
}

/** Reads a typed place and checks it can be used, leaving it as it was. A folder about to be created is not checked for access. */
export function inspectPlace(writtenPlace: string, shouldCreate: boolean, deps: SetupDeps): InspectedPlace | ConnectRefusal {
  const place = parseBrainLocation(writtenPlace, contextOf(deps));
  if (!place || (shouldCreate && place.kind !== BrainKind.Folder)) return refuse(AccessProblem.UnsupportedPlace);
  if (place.kind === BrainKind.Git) {
    if (!deps.canReadRemote(place.location)) return refuse(AccessProblem.RemoteNotReadable, place.location);
    const permission = askPushPermission(place.identity, deps);
    if (permission === PushPermission.Denied) return refuse(AccessProblem.NoPushPermission, place.location);
    const publishingRisk = findRepositoryPublishingRisk(place.identity, place.identity, deps);
    return {
      place: place,
      isPushUnverified: permission === PushPermission.Unknown,
      isForThisRepositoryOnly: place.identity === resolveRepositoryKey(deps.cwd),
      ...(publishingRisk ? { publishingRisk: publishingRisk } : {}),
    };
  }
  if (isInLinkedWorktree(place.location, deps.cwd)) return refuse(AccessProblem.InLinkedWorktree, place.location);
  if (shouldCreate) {
    if (holdsPath(place.location, deps.homeDirectory)) return refuse(AccessProblem.TooBroad, place.location);
  } else {
    const folderProblem = checkFolderAccess(place.location, deps.homeDirectory);
    if (folderProblem) return refuse(folderProblem.problem, place.location, folderProblem.leftBehindPath);
  }
  const publishingRisk = findFolderPublishingRisk(place.location, deps);
  return {
    place: place,
    isPushUnverified: false,
    isForThisRepositoryOnly: isInCurrentRepository(place.location, deps.cwd),
    ...(publishingRisk ? { publishingRisk: publishingRisk } : {}),
  };
}

function describeBrain(place: BrainLocation, evidence: SetupEvidence[], deps: SetupDeps): BrainConnection {
  const stored = findSavedDetails(readBrainSetting(deps.dataDir), resolveRepositoryKey(deps.cwd), place, contextOf(deps));
  if (stored) return { ...stored, location: place.location };
  const brain = describeNewBrain(place);
  for (const { brain: known } of evidence) {
    brain.sections = { ...known.sections, ...brain.sections };
    if (brain.mapPath === BRAIN_MAP_FILE_NAME) brain.mapPath = known.mapPath;
  }
  return brain;
}

function checkApprovedMap(mapText: string, brain: BrainConnection): ConnectRefusal | undefined {
  const refusedPaths = findRefusedMapPaths(mapText);
  const { places } = parseBrainMap(mapText);
  if (brain.kind === BrainKind.Folder) {
    refusedPaths.push(...[brain.mapPath, ...places.map((place) => place.path)].filter((path) => !holdsPath(brain.location, join(brain.location, path))));
  }
  if (refusedPaths.length > 0) return refuse(AccessProblem.MapLeavesBrain, refusedPaths.join(", "));
  return places.length === 0 ? refuse(AccessProblem.NotAMap) : undefined;
}

function writeApprovedMap(brain: BrainConnection, mapText: string): MapOutcome {
  if (brain.kind === BrainKind.Git) return MapOutcome.NeedsPullRequest;
  try {
    writeFileSync(join(brain.location, brain.mapPath), mapText, { flag: "wx" });
    return MapOutcome.Written;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return MapOutcome.AlreadyThere;
    throw error;
  }
}

function draftForFolder(brain: BrainConnection): Pick<ConnectSuccess, "draftMap" | "outline"> {
  if (brain.kind !== BrainKind.Folder || existsSync(join(brain.location, brain.mapPath))) return {};
  const outline = outlineKnowledgeBase(brain.location);
  return { draftMap: draftBrainMap(brain.name, outline), outline: outline };
}

function findInstructionLine(brain: BrainConnection, repositoryKey: string | undefined, deps: SetupDeps): string | undefined {
  const workingTreeRoot = findWorkingTreeRoot(deps.cwd);
  if (brain.kind !== BrainKind.Git || repositoryKey === undefined || workingTreeRoot === undefined) return undefined;
  if (readInstructionPlace(workingTreeRoot) !== undefined) return undefined;
  return checkPublishTarget(repositoryKey, deps).isTreatedAsPublic ? undefined : `Muggle Brain: ${brain.location}`;
}

/**
 * Checks a place and saves it as the brain, for every repository or this one. An existing knowledge base is only read,
 * and its map is written only when the request carries one the user approved.
 * @throws When the setting cannot be saved.
 */
export function connectBrain(request: ConnectRequest, deps: SetupDeps): ConnectResult {
  const repositoryKey = resolveRepositoryKey(deps.cwd);
  if (request.isForThisRepository && repositoryKey === undefined) return refuse(AccessProblem.NotInRepository);
  const save = (choice: BrainChoice, isForThisRepository: boolean): void => {
    if (isForThisRepository && repositoryKey !== undefined) saveRepositoryBrain(repositoryKey, choice, deps.dataDir);
    else saveDefaultBrain(choice, deps.dataDir);
  };
  const resolveHere = (): ConnectSuccess["resolution"] =>
    resolveBrain({ cwd: deps.cwd, dataDir: deps.dataDir, homeDirectory: deps.homeDirectory });

  if (request.isNone) {
    const isForThisRepository = request.isForThisRepository ?? false;
    save({ kind: BrainKind.None }, isForThisRepository);
    return {
      outcome: ConnectOutcome.Connected,
      resolution: resolveHere(),
      isPushUnverified: false,
      isForThisRepositoryOnly: isForThisRepository,
    };
  }

  const inspected = inspectPlace(request.place ?? "", request.shouldCreate ?? false, deps);
  if ("outcome" in inspected) return inspected;
  // One repository must not quietly collect every other repository's designs.
  const isForThisRepositoryOnly = request.isForThisRepository || inspected.isForThisRepositoryOnly;
  const warning = request.isPublicationAccepted ? undefined : findUnacceptedWarning(inspected, isForThisRepositoryOnly, deps);
  if (warning) return { ...refuse(AccessProblem.PublicationNotAccepted, warning), warning: warning };

  const evidence = gatherEvidence(deps).filter((candidate) => isEvidenceOf(candidate, inspected.place, deps));
  const brain = describeBrain(inspected.place, evidence, deps);
  if (request.editors) brain.editors = request.editors;
  // Kept while the host cannot be asked; a repository found not to be public must be accepted again if that changes.
  const isPublicAccepted =
    inspected.publishingRisk?.isKnownPublic ||
    (inspected.publishingRisk && findSavedForSameUse(inspected.place, isForThisRepositoryOnly, deps)?.isPublicAccepted);
  if (isPublicAccepted) brain.isPublicAccepted = true;
  else delete brain.isPublicAccepted;
  const mapRefusal = request.approvedMapText === undefined ? undefined : checkApprovedMap(request.approvedMapText, brain);
  if (mapRefusal) return mapRefusal;

  let mapOutcome: MapOutcome | undefined;
  try {
    if (request.shouldCreate) {
      const starterOutcome = layOutStarter(brain.location, brain.name);
      if (starterOutcome === StarterOutcome.NotEmpty) return refuse(AccessProblem.NotEmpty, brain.location);
      if (starterOutcome === StarterOutcome.NotAFolder) return refuse(AccessProblem.NotAFolder, brain.location);
      // The starter has its own layout, whatever was known about this folder before.
      brain.mapPath = BRAIN_MAP_FILE_NAME;
      brain.sections = {};
      mapOutcome = MapOutcome.Written;
    } else if (request.approvedMapText !== undefined) {
      mapOutcome = writeApprovedMap(brain, request.approvedMapText);
      if (mapOutcome !== MapOutcome.AlreadyThere) brain.sections = resolveSectionPaths(parseBrainMap(request.approvedMapText), brain.sections);
    }
  } catch {
    return refuse(AccessProblem.NotWritable, brain.location);
  }
  save(brain, isForThisRepositoryOnly);

  const instructionLine = findInstructionLine(brain, repositoryKey, deps);
  return {
    outcome: ConnectOutcome.Connected,
    brain: brain,
    resolution: resolveHere(),
    isPushUnverified: inspected.isPushUnverified,
    isForThisRepositoryOnly: isForThisRepositoryOnly,
    ...(mapOutcome ? { mapOutcome: mapOutcome } : {}),
    ...draftForFolder(brain),
    ...(instructionLine ? { instructionLine: instructionLine } : {}),
  };
}
