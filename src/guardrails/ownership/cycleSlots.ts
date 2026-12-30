import { readdirSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { MUGGLE_DO_SESSIONS_PATH_SEGMENTS, OWNER_FILE_NAME } from "../../pr-watch/constants.js";
import { readJsonRecord, readSlotPr, readSlotText } from "../../pr-watch/slotFiles.js";
import { SLOT_STATE_FILE_NAME, STOPPED_SLOT_SUFFIX } from "../constants.js";
import { isInsideWorkingTree, isSlotInFlight, listLiveSlotPaths, slotWorkingTrees } from "../muggleSlotActivity.js";
import { SLOT_BRANCH_LINES, SLOT_BRANCH_SEPARATOR } from "./constants.js";
import type { TrackedPr, WorkSite } from "./types.js";

const defaultSessionsDir = (): string => join(homedir(), ...MUGGLE_DO_SESSIONS_PATH_SEGMENTS);

function branchesOf(stateText: string): string[] {
  return [...stateText.matchAll(SLOT_BRANCH_LINES)].flatMap((branchLine) => branchLine[1].split(SLOT_BRANCH_SEPARATOR));
}

function namesRepo(slotText: string, repoKey: string): boolean {
  const repoName = repoKey.slice(repoKey.lastIndexOf("/") + 1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^\\w-])${repoName}(?:$|[^\\w-])`, "im").test(slotText);
}

/**
 * Whether a running Muggle cycle carries the change at a work site: one whose slot still has an open PR or a forward
 * run in flight, on that repo and branch.
 *
 * A slot that records no branch, as an adopted PR's does, carries whatever its own working tree holds. Which session
 * owns the slot does not matter: the change is Muggle's in every session that touches it.
 */
export function isCarriedByCycle(
  site: WorkSite,
  nowMs: number = Date.now(),
  sessionsDir: string = defaultSessionsDir(),
): boolean {
  const { directory, change } = site;
  if (!change) return false;
  return listLiveSlotPaths(sessionsDir).some((slotPath) => {
    const stateText = readSlotText(join(slotPath, SLOT_STATE_FILE_NAME));
    const branches = branchesOf(stateText);
    const isOnSite =
      branches.length > 0
        ? branches.includes(change.branch) && namesRepo(`${stateText}\n${readSlotPr(slotPath)?.url ?? ""}`, change.repo)
        : directory !== undefined && isInsideWorkingTree(directory, slotWorkingTrees(stateText));
    return isOnSite && isSlotInFlight(slotPath, stateText, nowMs);
  });
}

/**
 * Every PR a muggle-do slot tracks, merged and closed ones included; a slot its owner stopped tracks none.
 *
 * Output shape: `[{ prUrl: "https://github.com/acme/web/pull/7", ownerSessionId: "4f2a" }]`
 */
export function listTrackedPrs(sessionsDir: string = defaultSessionsDir()): TrackedPr[] {
  let slugs: string[];
  try {
    slugs = readdirSync(sessionsDir);
  } catch {
    return [];
  }
  return slugs
    .filter((slug) => !slug.endsWith(STOPPED_SLOT_SUFFIX))
    .flatMap((slug): TrackedPr[] => {
      const slotPath = join(sessionsDir, slug);
      const prUrl = readSlotPr(slotPath)?.url;
      if (typeof prUrl !== "string") return [];
      const ownerSessionId = readJsonRecord(join(slotPath, OWNER_FILE_NAME)).session_id;
      return [{ prUrl: prUrl, ownerSessionId: typeof ownerSessionId === "string" ? ownerSessionId : undefined }];
    });
}
