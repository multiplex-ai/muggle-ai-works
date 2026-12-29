import { homedir } from "os";
import { join } from "path";
import { defaultSkipProbes } from "../e2e-skip/probes.js";
import { MUGGLE_DO_SESSIONS_PATH_SEGMENTS, OWNER_FILE_NAME } from "../pr-watch/constants.js";
import { readJsonRecord, readSlotPr, readSlotText } from "../pr-watch/slotFiles.js";
import { isSameChange, repoKeyOfPrUrl, resolveTreeChange } from "./changeIdentity.js";
import { SLOT_BRANCH_LINE, SLOT_STATE_FILE_NAME } from "./constants.js";
import { hasOpenPr, listLiveSlotPaths, slotWorkingTrees } from "./muggleSlotActivity.js";
import type { ChangeIdentity, GuardrailState, TreeChangeProbes } from "./types.js";
import { isMemberChange, parseWaveMembers } from "./wavePrs.js";

function isSlotWorkingOn(slotPath: string, change: ChangeIdentity, probes: TreeChangeProbes): boolean {
  if (!hasOpenPr(slotPath)) return false;
  const stateText = readSlotText(join(slotPath, SLOT_STATE_FILE_NAME));
  if (parseWaveMembers(stateText).some((member) => isMemberChange(member, change))) return true;
  if (repoKeyOfPrUrl(readSlotPr(slotPath)?.url ?? "") !== change.repo) return false;
  const recordedBranch = SLOT_BRANCH_LINE.exec(stateText)?.[1];
  if (recordedBranch !== undefined) return recordedBranch === change.branch;
  return slotWorkingTrees(stateText).some((workingTree) => isSameChange(resolveTreeChange(workingTree, probes), change));
}

/**
 * Whether the session answers for a change: it opened the change's PR, or owns (`owner.json`) the muggle-do slot
 * whose open PR or wave is on that repo and branch.
 *
 * A slot another session owns, or none claims, never counts, even when it names a tree this session stands in.
 *
 * `sessionsDirOverride` points the scan at a throwaway tree for tests.
 */
export function isChangeAnsweredBySession(
  state: GuardrailState,
  change: ChangeIdentity,
  probes: TreeChangeProbes = defaultSkipProbes,
  sessionsDirOverride?: string,
): boolean {
  if (Object.values(state.prChanges ?? {}).some((prChange) => isSameChange(prChange, change))) return true;
  const sessionsDir = sessionsDirOverride ?? join(homedir(), ...MUGGLE_DO_SESSIONS_PATH_SEGMENTS);
  return listLiveSlotPaths(sessionsDir).some(
    (slotPath) =>
      readJsonRecord(join(slotPath, OWNER_FILE_NAME)).session_id === state.sessionId &&
      isSlotWorkingOn(slotPath, change, probes),
  );
}
