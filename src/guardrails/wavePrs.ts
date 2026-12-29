import { homedir } from "os";
import { join } from "path";
import { defaultSkipProbes } from "../e2e-skip/probes.js";
import { MUGGLE_DO_SESSIONS_PATH_SEGMENTS } from "../pr-watch/constants.js";
import { readSlotText } from "../pr-watch/slotFiles.js";
import { resolveTreeChange } from "./changeIdentity.js";
import {
  SLOT_STATE_FILE_NAME,
  SLOT_WAVE_MEMBER_LINE,
  SLOT_WAVE_MEMBERS_HEADER,
  SLOT_WAVE_ON_LINE,
  WAVE_MEMBER_HOST,
} from "./constants.js";
import { listLiveSlotPaths } from "./muggleSlotActivity.js";
import type { ChangeIdentity, TreeChangeProbes, WaveMember } from "./types.js";
import { defaultPrWalkthroughLookup } from "./walkthroughOwed.js";

/**
 * The members a slot's `state.md` records for its wave; empty when the slot is not a wave.
 *
 * Output shape: `[{ repo: "acme/web", branch: "users/me/x", prNumber: 12 }, { repo: "acme/api", branch: "users/me/x" }]`
 */
export function parseWaveMembers(stateText: string): WaveMember[] {
  if (!SLOT_WAVE_ON_LINE.test(stateText)) return [];
  const lines = stateText.split(/\r?\n/);
  const headerAt = lines.findIndex((line) => SLOT_WAVE_MEMBERS_HEADER.test(line));
  if (headerAt < 0) return [];
  const members: WaveMember[] = [];
  for (const line of lines.slice(headerAt + 1)) {
    const memberLine = SLOT_WAVE_MEMBER_LINE.exec(line);
    if (!memberLine) break;
    members.push({
      repo: memberLine[1],
      branch: memberLine[2],
      prNumber: memberLine[3] ? Number(memberLine[3]) : undefined,
    });
  }
  return members;
}

/** Whether a wave member is on the given repo and branch. */
export function isMemberChange(member: WaveMember, change: ChangeIdentity): boolean {
  return `${WAVE_MEMBER_HOST}/${member.repo}`.toLowerCase() === change.repo && member.branch === change.branch;
}

/**
 * Every open PR of the wave the working tree's change belongs to, as the muggle-do slots recording that wave list
 * them; empty when the change is in no wave. Read from local files only, so a detached hook job spends no provider
 * call on it.
 *
 * `sessionsDirOverride` points the scan at a throwaway tree for tests.
 *
 * Output shape: `["https://github.com/acme/web/pull/12", "https://github.com/acme/api/pull/40"]`
 */
export function findWavePrUrls(
  cwd: string,
  probes: TreeChangeProbes = defaultSkipProbes,
  sessionsDirOverride?: string,
): string[] {
  const treeChange = resolveTreeChange(cwd, probes);
  if (!treeChange) return [];
  const sessionsDir = sessionsDirOverride ?? join(homedir(), ...MUGGLE_DO_SESSIONS_PATH_SEGMENTS);
  const wavePrUrls = new Set<string>();
  for (const slotPath of listLiveSlotPaths(sessionsDir)) {
    const members = parseWaveMembers(readSlotText(join(slotPath, SLOT_STATE_FILE_NAME)));
    if (!members.some((member) => isMemberChange(member, treeChange))) continue;
    for (const member of members) {
      if (member.prNumber !== undefined) {
        wavePrUrls.add(`https://${WAVE_MEMBER_HOST}/${member.repo}/pull/${member.prNumber}`);
      }
    }
  }
  return [...wavePrUrls];
}

/**
 * The PRs a local run of the working tree in the current directory reports its progress to: the PR of the branch
 * checked out there and, when that change is part of a wave, every member's PR — the wave's members are tested as one
 * stack. May repeat a PR or hold `null`.
 *
 * Output shape: `["https://github.com/acme/web/pull/12", "https://github.com/acme/web/pull/12", "https://github.com/acme/api/pull/40"]`
 */
export function findProgressPrUrls(): (string | null)[] {
  return [defaultPrWalkthroughLookup.branchPrUrl(), ...findWavePrUrls(process.cwd())];
}
