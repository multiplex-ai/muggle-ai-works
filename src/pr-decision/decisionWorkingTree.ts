import { defaultSkipProbes } from "../e2e-skip/probes.js";
import { resolveTreeChange } from "../guardrails/changeIdentity.js";
import { WAVE_MEMBER_HOST } from "../guardrails/constants.js";
import type { TreeChangeProbes } from "../guardrails/types.js";
import type { PrCoordinates } from "../pr-walkthrough/types.js";

/**
 * The first candidate checkout on the pull request's repo and head branch, or null when none is. A spec block is
 * committed to the head branch, so a checkout of another repo, or of this repo on another branch, never gets one.
 * @param candidatePaths - The slot's working trees first, then the command's own directory.
 */
export function selectPrWorkingTree(
  candidatePaths: string[],
  pr: PrCoordinates,
  headRef: string,
  probes: TreeChangeProbes = defaultSkipProbes,
): string | null {
  const prRepoKey = `${WAVE_MEMBER_HOST}/${pr.repo}`.toLowerCase();
  return (
    candidatePaths.find((candidatePath) => {
      const treeChange = resolveTreeChange(candidatePath, probes);
      return treeChange?.repo === prRepoKey && treeChange.branch === headRef;
    }) ?? null
  );
}
