import { PreferenceKey } from "../../../packages/mcps/src/shared/preferences-types.js";
import { ALWAYS_PREFERENCE_VALUE } from "../../pr-watch/constants.js";
import { resolveUserPreferenceValue } from "../../pr-watch/watchPreferences.js";
import { isSameChange } from "../changeIdentity.js";
import { isPrCoveredBySkip, isPrOfSkipChange } from "../skipScope.js";
import type { ChangeIdentity, GuardrailState, WalkthroughScope } from "../types.js";
import { isMugglePr } from "./muggleWork.js";

/**
 * Whether the user's own preferences file extends a gate to work that is not Muggle's. The shipped default is
 * `always` for every user, so it says nothing about what this one wants.
 */
export function isExtendedToOrdinaryWork(preferenceKey: PreferenceKey): boolean {
  return resolveUserPreferenceValue(preferenceKey) === ALWAYS_PREFERENCE_VALUE;
}

/** The PRs opened this session that owe a watch: Muggle's, or all of them once the user set `autoWatchPR=always`. */
export function prsOwingWatch(state: GuardrailState): string[] {
  if (isExtendedToOrdinaryWork(PreferenceKey.AutoWatchPR)) return state.prsHandled;
  return state.prsHandled.filter((prUrl) => isMugglePr(state, prUrl));
}

/**
 * Whether a PR owes a walkthrough: Muggle's, one whose change was tested or skipped this session, or any once the
 * user set `postPRVisualWalkthrough=always`.
 */
export function isWalkthroughExpected(state: GuardrailState, prUrl: string): boolean {
  return (
    isExtendedToOrdinaryWork(PreferenceKey.PostPRVisualWalkthrough) ||
    isPrOfSkipChange(state, prUrl) ||
    isPrCoveredBySkip(state, prUrl) ||
    (state.e2eTestedChanges ?? []).some((testedChange) => isSameChange(testedChange, state.prChanges?.[prUrl])) ||
    isMugglePr(state, prUrl)
  );
}

/**
 * Which PRs a walkthrough scan checks. The working branch's PR counts when its change is one this session tested or
 * skipped; when no run or skip could be tied to a change, the tree the session stands in is taken as the one tested.
 */
export function resolveWalkthroughScope(state: GuardrailState, treeChange: ChangeIdentity | undefined): WalkthroughScope {
  const judgedChanges = [...(state.e2eTestedChanges ?? []), state.e2eSkipVerifiedChange].filter((change) => change !== undefined);
  return {
    isPrInScope: (prUrl) => isWalkthroughExpected(state, prUrl),
    isBranchPrInScope: judgedChanges.length === 0 || judgedChanges.some((change) => isSameChange(change, treeChange)),
  };
}
