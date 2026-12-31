/**
 * Folds the journaled touches into the session's artifacts: each event becomes the artifacts it names, with the
 * discipline its kind gives, and the ledger keeps one record per artifact.
 */

import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";

import {
  TASTE_CHECK_GIT_TIMEOUT_MS,
  TASTE_CHECK_STORED_TEXT_MAX_CHARACTERS,
  TASTE_PUBLISHED_REF_PREFIX,
  TASTE_RUN_REF_PREFIX,
} from "./constants.js";
import { isPathInside, resolveFileArtifactKind, resolvePublishedTextKind, resolveRunScreensKind } from "./artifact-discipline.js";
import { listCommandOutputPaths, readPublishedText } from "./command-artifacts.js";
import {
  TasteArtifactSource,
  type ITasteArtifactEvent,
  type ITasteArtifactRecord,
  type ITasteArtifactTouch,
  type ITasteCheckLedger,
  type TasteCheckCommandRunner,
} from "./types.js";

/**
 * The ledger key of a local run's screens.
 * @param runId - The run.
 * @returns `run:<runId>`.
 */
export function toRunArtifactRef(runId: string): string {
  return `${TASTE_RUN_REF_PREFIX}${runId}`;
}

function toPublishedRef(event: ITasteArtifactEvent, publishedText: string): string {
  if (event.url) return event.url;
  return `${TASTE_PUBLISHED_REF_PREFIX}${createHash("sha1").update(publishedText).digest("hex").slice(0, 12)}`;
}

function fileTouch(filePath: string, source: TasteArtifactSource, at: number, dataDir: string): ITasteArtifactTouch[] {
  const resolution = resolveFileArtifactKind(filePath, dataDir);
  return resolution ? [{ ...resolution, artifactRef: filePath, source: source, at: at }] : [];
}

/**
 * The artifacts one journaled event names. A file tool's path counts inside the event's working directory; a path a
 * command names as its output counts wherever it is.
 * @param event - The event.
 * @param dataDir - Muggle home directory, whose files are never artifacts.
 * @returns Its touches; empty when it named none.
 */
export function listEventTouches(event: ITasteArtifactEvent, dataDir: string): ITasteArtifactTouch[] {
  const cwd = event.cwd ?? process.cwd();
  switch (event.source) {
    case TasteArtifactSource.FileTool:
    case TasteArtifactSource.ChangeSet:
    case TasteArtifactSource.OnDemand: {
      const namedDiscipline = event.disciplineId === undefined ? {} : { disciplineId: event.disciplineId };
      if (event.text !== undefined) {
        const publishedText = event.text.slice(0, TASTE_CHECK_STORED_TEXT_MAX_CHARACTERS);
        return [
          {
            ...resolvePublishedTextKind(),
            ...namedDiscipline,
            artifactRef: event.ref ?? toPublishedRef(event, publishedText),
            source: event.source,
            publishedText: publishedText,
            at: event.at,
          },
        ];
      }
      if (!event.path) return [];
      const filePath = path.resolve(cwd, event.path);
      const isInWorkingDirectory = event.source === TasteArtifactSource.OnDemand || !event.cwd || isPathInside(filePath, event.cwd);
      return isInWorkingDirectory ? fileTouch(filePath, event.source, event.at, dataDir).map((touch) => ({ ...touch, ...namedDiscipline })) : [];
    }
    case TasteArtifactSource.Command: {
      if (!event.command) return [];
      const outputTouches = listCommandOutputPaths(event.command, cwd).flatMap((outputPath) =>
        fileTouch(outputPath, TasteArtifactSource.Command, event.at, dataDir),
      );
      const publishedText = readPublishedText(event.command, cwd);
      const publishedTouches: ITasteArtifactTouch[] = publishedText
        ? [
            {
              ...resolvePublishedTextKind(),
              artifactRef: toPublishedRef(event, publishedText),
              source: TasteArtifactSource.Published,
              publishedText: publishedText.slice(0, TASTE_CHECK_STORED_TEXT_MAX_CHARACTERS),
              at: event.at,
            },
          ]
        : [];
      return [...outputTouches, ...publishedTouches];
    }
    case TasteArtifactSource.LocalRun:
      return event.runId
        ? [{ ...resolveRunScreensKind(), artifactRef: toRunArtifactRef(event.runId), source: TasteArtifactSource.LocalRun, runId: event.runId, at: event.at }]
        : [];
    default:
      return [];
  }
}

/**
 * Events with each tool call once: a call whose hook launched more than once is journaled more than once.
 * @param events - The events, in order.
 * @returns The events, first of each tool call kept.
 */
export function dedupeTasteArtifactEvents(events: readonly ITasteArtifactEvent[]): ITasteArtifactEvent[] {
  const seenToolUseIds = new Set<string>();
  return events.filter((event) => {
    if (!event.toolUseId) return true;
    const eventKey = `${event.source}:${event.toolUseId}`;
    if (seenToolUseIds.has(eventKey)) return false;
    seenToolUseIds.add(eventKey);
    return true;
  });
}

/**
 * The files a repository's ignore rules exclude, among those a file tool or the change set touched; a command's named
 * output is kept whatever the rules say.
 * @param touches - The touches.
 * @param runCommand - Runs git.
 * @returns The refs to drop.
 */
export function listIgnoredTouchRefs(touches: readonly ITasteArtifactTouch[], runCommand: TasteCheckCommandRunner): Set<string> {
  const checkedPaths = touches
    .filter((touch) => touch.source === TasteArtifactSource.FileTool || touch.source === TasteArtifactSource.ChangeSet)
    .map((touch) => touch.artifactRef);
  const ignoredRefs = new Set<string>();
  const pathsByDirectory = new Map<string, string[]>();
  for (const checkedPath of checkedPaths) {
    const directory = path.dirname(checkedPath);
    pathsByDirectory.set(directory, [...(pathsByDirectory.get(directory) ?? []), checkedPath]);
  }
  for (const [directory, directoryPaths] of pathsByDirectory) {
    if (!fs.existsSync(directory)) continue;
    const outcome = runCommand("git", ["-C", directory, "check-ignore", "--stdin"], {
      encoding: "utf-8",
      input: directoryPaths.join("\n"),
      timeout: TASTE_CHECK_GIT_TIMEOUT_MS,
      windowsHide: true,
    });
    // Exit 1 means nothing is ignored; 128 means the directory is not in a repository, where no rule applies.
    if (outcome.status !== 0) continue;
    for (const ignoredLine of outcome.stdout.split(/\r?\n/)) {
      const ignoredPath = ignoredLine.trim();
      if (ignoredPath) ignoredRefs.add(path.resolve(directory, ignoredPath));
    }
  }
  return ignoredRefs;
}

/**
 * The ledger's artifacts with the touches merged in: a new artifact is recorded, a known one moves its last touch.
 * @param artifacts - The ledger's artifacts.
 * @param touches - The touches, in order.
 * @returns The merged artifacts.
 */
export function mergeTasteArtifactTouches(
  artifacts: ITasteCheckLedger["artifacts"],
  touches: readonly ITasteArtifactTouch[],
): ITasteCheckLedger["artifacts"] {
  const mergedArtifacts: Record<string, ITasteArtifactRecord> = { ...artifacts };
  for (const touch of touches) {
    const touchedAt = new Date(touch.at * 1_000).toISOString();
    const knownRecord = mergedArtifacts[touch.artifactRef];
    mergedArtifacts[touch.artifactRef] = {
      ...knownRecord,
      artifactRef: touch.artifactRef,
      kind: touch.kind,
      medium: touch.medium,
      disciplineId: touch.disciplineId,
      source: touch.source,
      firstTouchedAt: knownRecord?.firstTouchedAt ?? touchedAt,
      lastTouchedAt: touchedAt,
      ...(touch.publishedText === undefined ? {} : { publishedText: touch.publishedText }),
      ...(touch.runId === undefined ? {} : { runId: touch.runId }),
    };
  }
  return mergedArtifacts;
}

/**
 * The turn's change set, for a host whose edits raise no event: each file git reports changed or new in the working
 * directory whose content changed since the turn began.
 * @param cwd - The session's working directory.
 * @param turnStartedAtMs - When the turn began.
 * @param runCommand - Runs git.
 * @returns One event per changed file.
 */
export function listTurnChangeSetEvents(cwd: string, turnStartedAtMs: number, runCommand: TasteCheckCommandRunner): ITasteArtifactEvent[] {
  const outcome = runCommand("git", ["-C", cwd, "status", "--porcelain=v1", "-z", "--untracked-files=all"], {
    encoding: "utf-8",
    timeout: TASTE_CHECK_GIT_TIMEOUT_MS,
    windowsHide: true,
  });
  if (outcome.status !== 0) return [];
  const rootOutcome = runCommand("git", ["-C", cwd, "rev-parse", "--show-toplevel"], {
    encoding: "utf-8",
    timeout: TASTE_CHECK_GIT_TIMEOUT_MS,
    windowsHide: true,
  });
  const repositoryRoot = rootOutcome.status === 0 ? rootOutcome.stdout.trim() : cwd;
  const statusEntries = outcome.stdout.split("\0");
  const events: ITasteArtifactEvent[] = [];
  for (let entryIndex = 0; entryIndex < statusEntries.length; entryIndex += 1) {
    const statusEntry = statusEntries[entryIndex];
    if (statusEntry.length < 4) continue;
    const statusCode = statusEntry.slice(0, 2);
    // A rename's source path follows in its own entry.
    if (statusCode.includes("R") || statusCode.includes("C")) entryIndex += 1;
    if (statusCode.includes("D")) continue;
    const filePath = path.resolve(repositoryRoot, statusEntry.slice(3));
    try {
      const modifiedAtMs = fs.statSync(filePath).mtimeMs;
      if (modifiedAtMs >= turnStartedAtMs) {
        events.push({ source: TasteArtifactSource.ChangeSet, path: filePath, cwd: cwd, at: Math.floor(modifiedAtMs / 1_000) });
      }
    } catch {
      // Gone since git listed it.
    }
  }
  return events;
}

/**
 * The turn's change set less what was judged since it was written: the edits a host without edit events made since
 * the last turn ended.
 * @param ledger - The session's ledger, whose last turn end the change set runs from.
 * @param cwd - The session's working directory.
 * @param runCommand - Runs git.
 * @param dataDir - Muggle home directory, whose files are never artifacts.
 * @returns One event per changed artifact not judged since.
 */
export function listUnjudgedChangeSetEvents(
  ledger: ITasteCheckLedger,
  cwd: string,
  runCommand: TasteCheckCommandRunner,
  dataDir: string,
): ITasteArtifactEvent[] {
  const turnStartedAtMs = Date.parse(ledger.lastTurnEndAt ?? ledger.createdAt);
  return listTurnChangeSetEvents(cwd, turnStartedAtMs, runCommand).filter((event) => {
    if (!event.path || !resolveFileArtifactKind(event.path, dataDir)) return false;
    const checkedAt = ledger.artifacts[event.path]?.checkedAt;
    return !checkedAt || Math.floor(Date.parse(checkedAt) / 1_000) < event.at;
  });
}
