import { readdirSync, statSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { MUGGLE_DO_SESSIONS_PATH_SEGMENTS, OWNER_FILE_NAME } from "../pr-watch/constants.js";
import { readJsonRecord, readSlotPr, readSlotText } from "../pr-watch/slotFiles.js";
import { isSlotFinalized } from "./slotFinalized.js";
import {
  ABSOLUTE_PATH_IN_TEXT,
  FORWARD_CYCLE_ACTIVE_WINDOW_MS,
  SLOT_ITERATIONS_DIR_NAME,
  SLOT_STATE_FILE_NAME,
  SLOT_WORKING_TREE_LINE,
  STAGE_8_DONE_MARKER,
  STOPPED_SLOT_SUFFIX,
  TERMINAL_SLOT_PR_STATES,
} from "./constants.js";

// Windows paths compare case-blind and with either separator, so both sides are folded the same way.
function comparablePath(path: string): string {
  const forwardSlashed = path.replace(/\\/g, "/").replace(/\/+$/, "");
  return /^[A-Za-z]:/.test(forwardSlashed) ? forwardSlashed.toLowerCase() : forwardSlashed;
}

/** The working trees a slot's `state.md` names, as absolute paths. */
export function slotWorkingTrees(stateText: string): string[] {
  return [...stateText.matchAll(SLOT_WORKING_TREE_LINE)]
    .map((lineMatch) => ABSOLUTE_PATH_IN_TEXT.exec(lineMatch[1])?.[1])
    .filter((path): path is string => path !== undefined);
}

/** Whether a directory is one of the working trees or inside one. */
export function isInsideWorkingTree(cwd: string, workingTrees: string[]): boolean {
  const comparableCwd = comparablePath(cwd);
  return workingTrees.some((workingTree) => {
    const comparableTree = comparablePath(workingTree);
    return comparableCwd === comparableTree || comparableCwd.startsWith(`${comparableTree}/`);
  });
}

/** Whether a slot tracks a PR it has not recorded as merged or closed. */
export function hasOpenPr(slotPath: string): boolean {
  const slotPr = readSlotPr(slotPath);
  if (typeof slotPr?.url !== "string") return false;
  const recordedState = typeof slotPr.state === "string" ? slotPr.state.toLowerCase() : "";
  return !(TERMINAL_SLOT_PR_STATES as readonly string[]).includes(recordedState);
}

function iterationFiles(slotPath: string): string[] {
  try {
    return readdirSync(join(slotPath, SLOT_ITERATIONS_DIR_NAME)).map((fileName) =>
      join(slotPath, SLOT_ITERATIONS_DIR_NAME, fileName),
    );
  } catch {
    return [];
  }
}

function lastTouchedMs(filePaths: string[]): number {
  return Math.max(
    0,
    ...filePaths.map((filePath) => {
      try {
        return statSync(filePath).mtimeMs;
      } catch {
        return 0;
      }
    }),
  );
}

// A forward cycle owns its slot from bootstrap until Stage 8 hands the PR to the watcher; the marker can land in
// state.md or in an iteration's stage log.
function isForwardCycleInFlight(slotPath: string, stateText: string, nowMs: number): boolean {
  if (stateText === "") return false;
  const stageLogs = iterationFiles(slotPath);
  if (STAGE_8_DONE_MARKER.test(stateText)) return false;
  if (stageLogs.some((stageLog) => STAGE_8_DONE_MARKER.test(readSlotText(stageLog)))) return false;
  return nowMs - lastTouchedMs([join(slotPath, SLOT_STATE_FILE_NAME), ...stageLogs]) <= FORWARD_CYCLE_ACTIVE_WINDOW_MS;
}

const defaultSessionsDir = (): string => join(homedir(), ...MUGGLE_DO_SESSIONS_PATH_SEGMENTS);

const readStateText = (slotPath: string): string => readSlotText(join(slotPath, SLOT_STATE_FILE_NAME));

/** Whether a slot still has work under way: an open PR, or a forward cycle that has not reached Stage 8. */
export function isSlotInFlight(slotPath: string, stateText: string, nowMs: number): boolean {
  return hasOpenPr(slotPath) || isForwardCycleInFlight(slotPath, stateText, nowMs);
}

/** Every muggle-do slot under `sessionsDir` that is neither stopped nor finalized; empty when the dir is unreadable. */
export function listLiveSlotPaths(sessionsDir: string): string[] {
  let slugs: string[];
  try {
    slugs = readdirSync(sessionsDir);
  } catch {
    return [];
  }
  return slugs
    .filter((slug) => !slug.endsWith(STOPPED_SLOT_SUFFIX))
    .map((slug) => join(sessionsDir, slug))
    .filter((slotPath) => !isSlotFinalized(slotPath));
}

/** The live slots a session owns (`owner.json`), or whose `state.md` names a working tree holding `cwd`. */
export function listOwnedSlotPaths(sessionId: string, cwd: string | undefined, sessionsDir: string = defaultSessionsDir()): string[] {
  return listLiveSlotPaths(sessionsDir).filter((slotPath) => {
    const isOwnedBySession = sessionId !== "" && readJsonRecord(join(slotPath, OWNER_FILE_NAME)).session_id === sessionId;
    return isOwnedBySession || (cwd !== undefined && cwd !== "" && isInsideWorkingTree(cwd, slotWorkingTrees(readStateText(slotPath))));
  });
}

/**
 * The muggle-do slots active for a session: slots the session owns (`owner.json`), or whose `state.md` names a working
 * tree holding `cwd`, that have an open PR or a forward cycle that has not reached Stage 8. A stopped or finalized
 * slot is never active.
 *
 * `sessionsDirOverride` points the scan at a throwaway tree for tests.
 */
export function findActiveMuggleSlots(
  sessionId: string,
  cwd: string | undefined,
  nowMs: number = Date.now(),
  sessionsDirOverride?: string,
): string[] {
  return listOwnedSlotPaths(sessionId, cwd, sessionsDirOverride).filter((slotPath) => isSlotInFlight(slotPath, readStateText(slotPath), nowMs));
}
