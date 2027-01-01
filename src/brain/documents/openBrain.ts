import { mkdirSync } from "fs";
import { resolve } from "path";
import { getDataDir } from "../../../packages/mcps/src/shared/data-dir.js";
import { parseBrainMap, resolveSectionPaths } from "../map/brainMap.js";
import { findWorkingTreeRoot, repositoryKeyOfRemote, resolveRepositoryKey } from "../setting/repositoryKey.js";
import { BrainKind, BrainResolutionStatus, type BrainConnection, type BrainResolution } from "../setting/types.js";
import { decodeText } from "./documentText.js";
import { BrainDocumentError } from "./errors.js";
import { createFolderSource, openFolderRoot } from "./folderSource.js";
import { defaultGitRunner } from "./gitRunner.js";
import { openGitSource } from "./gitSource.js";
import { rememberWording } from "./quotes.js";
import { BrainDocumentProblem, type DocumentSource, type FolderRoot, type OpenBrain, type OpenBrainDeps, type OpenBrainResult } from "./types.js";

/** The real machine's edges. */
export function createDefaultOpenBrainDeps(): OpenBrainDeps {
  return { dataDir: getDataDir(), runGit: defaultGitRunner };
}

function readMapText(source: DocumentSource, mapPath: string): string | undefined {
  try {
    const bytes = source.read(mapPath);
    return bytes && decodeText(bytes);
  } catch (error) {
    if (error instanceof BrainDocumentError && error.problem !== BrainDocumentProblem.Unreachable) return undefined;
    throw error;
  }
}

function describeOpened(connection: BrainConnection, source: DocumentSource, dataDir: string, folder?: FolderRoot): OpenBrain {
  const mapText = readMapText(source, connection.mapPath);
  if (mapText !== undefined) rememberWording(connection.location, mapText, dataDir);
  const map = mapText === undefined ? undefined : parseBrainMap(mapText);
  return {
    connection: connection,
    ...(map ? { map: map } : {}),
    sections: resolveSectionPaths(map, connection.sections),
    source: source,
    ...(folder ? { folder: folder } : {}),
    dataDir: dataDir,
  };
}

/** Opens the brain a lookup found, fetching a git one; only a ready lookup is ever opened. */
export function openBrain(resolution: BrainResolution, deps: OpenBrainDeps = createDefaultOpenBrainDeps()): OpenBrainResult {
  if (resolution.status !== BrainResolutionStatus.Ready) return { status: resolution.status };
  mkdirSync(deps.dataDir, { recursive: true });
  const connection = resolution.brain;
  const folder = connection.kind === BrainKind.Folder ? openFolderRoot(connection.location) : undefined;
  try {
    const source = folder ? createFolderSource(folder) : connection.kind === BrainKind.Git ? openGitSource(connection.location, deps) : undefined;
    if (!source) return { status: BrainResolutionStatus.Unreachable };
    return { status: BrainResolutionStatus.Ready, brain: describeOpened(connection, source, deps.dataDir, folder) };
  } catch (error) {
    if (error instanceof BrainDocumentError && error.problem === BrainDocumentProblem.Unreachable) {
      return { status: BrainResolutionStatus.Unreachable };
    }
    throw error;
  }
}

/**
 * Opens a worktree of a git brain for writing.
 * @throws {BrainDocumentError} When the folder is not the root of a working tree of that brain's repository.
 */
export function openBrainWorktree(connection: BrainConnection, worktreePath: string, dataDir: string = getDataDir()): OpenBrain {
  const location = resolve(worktreePath);
  const folder = openFolderRoot(location);
  const brainKey = connection.kind === BrainKind.Git ? repositoryKeyOfRemote(connection.location) : undefined;
  const isBrainWorktree = brainKey !== undefined && findWorkingTreeRoot(location) === location && resolveRepositoryKey(location) === brainKey;
  if (!folder || folder.isNew || !isBrainWorktree) {
    throw new BrainDocumentError(BrainDocumentProblem.Unreachable, `${location} is not the root of a worktree of the brain's repository.`);
  }
  return describeOpened(connection, createFolderSource(folder), dataDir, folder);
}
