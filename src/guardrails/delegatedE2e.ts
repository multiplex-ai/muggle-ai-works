import { callFailed } from "./callOutcome.js";
import {
  ACCEPTANCE_REPORT_MARKERS,
  ACCEPTANCE_TESTER_SUBAGENT_TYPE,
  DELEGATED_DO_RUN_WINDOW_MS,
  DELEGATED_E2E_WINDOW_MS,
  DO_RUNNER_BRIEF_BRANCH_LINE,
  DO_RUNNER_REPORT_MARKER,
  DO_RUNNER_SUBAGENT_TYPE,
  SUBAGENT_DISPATCH_TOOL_NAMES,
} from "./constants.js";
import { extractPrUrls } from "./prUrls.js";
import type { ChangeIdentity, E2eDelegation, GuardrailState, HookInput } from "./types.js";

function carriesReport(input: HookInput, markers: readonly string[]): boolean {
  const response = JSON.stringify(input.tool_response ?? "");
  return markers.some((marker) => response.includes(marker));
}

/** Whether this call launched `subagentType` into the background — dispatched, accepted, and not already reported. */
function isBackgroundDispatch(input: HookInput, subagentType: RegExp, reportMarkers: readonly string[]): boolean {
  if (!(SUBAGENT_DISPATCH_TOOL_NAMES as readonly string[]).includes(input.tool_name ?? "")) return false;
  if (!subagentType.test(input.tool_input?.subagent_type ?? "")) return false;
  return !callFailed(input) && !carriesReport(input, reportMarkers);
}

/**
 * The PRs named by an acceptance-tester this call launched into the background, or null when it launched none.
 *
 * A foreground dispatch returns with the agent's report already in hand, so it
 * is over by the time this hook sees it and is never recorded.
 *
 * Output shape: `["https://github.com/o/r/pull/7"]` — empty when the brief predates its PR.
 */
export function detectBackgroundAcceptanceDispatch(input: HookInput): string[] | null {
  if (!isBackgroundDispatch(input, ACCEPTANCE_TESTER_SUBAGENT_TYPE, ACCEPTANCE_REPORT_MARKERS)) return null;
  return extractPrUrls(input.tool_input?.prompt ?? "");
}

/**
 * The delegation a background do-runner this call launched records, or null when it launched none.
 *
 * Its PRs open after dispatch, so it is keyed by the `Branch:` prefixes its brief names
 * as well as any PR URL the brief already carries (a resumed cycle's).
 *
 * Output shape: `{ dispatchedAt: 1700000000000, prUrls: [], branchPrefixes: ["users/me/fix-login"], windowMs: 14400000 }`
 */
export function detectBackgroundDoRunnerDispatch(input: HookInput, dispatchedAt: number): E2eDelegation | null {
  if (!isBackgroundDispatch(input, DO_RUNNER_SUBAGENT_TYPE, [DO_RUNNER_REPORT_MARKER])) return null;
  const brief = input.tool_input?.prompt ?? "";
  const branchPrefixes = [...new Set([...brief.matchAll(DO_RUNNER_BRIEF_BRANCH_LINE)].map((match) => match[1]))];
  return {
    dispatchedAt: dispatchedAt,
    prUrls: extractPrUrls(brief),
    branchPrefixes: branchPrefixes,
    windowMs: DELEGATED_DO_RUN_WINDOW_MS,
  };
}

/**
 * The delegation any background E2E-driving agent this call launched records, or null when it launched none.
 *
 * Output shape: `{ dispatchedAt: 1700000000000, prUrls: ["https://github.com/o/r/pull/7"] }`
 */
export function detectBackgroundDelegation(input: HookInput, dispatchedAt: number): E2eDelegation | null {
  const acceptancePrUrls = detectBackgroundAcceptanceDispatch(input);
  if (acceptancePrUrls !== null) return { dispatchedAt: dispatchedAt, prUrls: acceptancePrUrls };
  return detectBackgroundDoRunnerDispatch(input, dispatchedAt);
}

function liveDelegations(state: GuardrailState, now: number): E2eDelegation[] {
  return (state.e2eDelegations ?? []).filter(
    (delegation) => now - delegation.dispatchedAt < (delegation.windowMs ?? DELEGATED_E2E_WINDOW_MS),
  );
}

const isBuildDelegation = (delegation: E2eDelegation): boolean => delegation.branchPrefixes !== undefined;

/**
 * Record a background dispatch, dropping any whose window has already closed. A do-runner carries the build it was
 * handed, so the session that dispatched it no longer owes that build's PR.
 */
export function applyE2eDelegation(state: GuardrailState, delegation: E2eDelegation): GuardrailState {
  const recorded = { ...state, e2eDelegations: [...liveDelegations(state, delegation.dispatchedAt), delegation] };
  return isBuildDelegation(delegation) && state.muggleBuildEntered ? { ...recorded, muggleBuildEntered: false } : recorded;
}

/** Whether a background do-runner may still be building. */
export function isBuildDelegationInFlight(state: GuardrailState, now: number): boolean {
  return liveDelegations(state, now).some(isBuildDelegation);
}

/** Whether a background agent may still be running its browser. */
export function isE2eDelegationInFlight(state: GuardrailState, now: number): boolean {
  return liveDelegations(state, now).length > 0;
}

/** Whether a live background run answers for a PR: named in its brief, or opened on a branch the brief claims. */
export function isPrDelegated(
  prUrl: string,
  prChange: ChangeIdentity | undefined,
  state: GuardrailState,
  now: number,
): boolean {
  return liveDelegations(state, now).some(
    (delegation) =>
      delegation.prUrls.includes(prUrl) ||
      (prChange !== undefined && (delegation.branchPrefixes ?? []).some((prefix) => prChange.branch.startsWith(prefix))),
  );
}

/**
 * The PRs left once those awaiting their own background run are set aside.
 *
 * A PR whose run is still in flight is not owed a walkthrough or a watch yet —
 * named in a brief, or opened on a branch a live do-runner's brief claims.
 * Every other PR is owed, whatever else is running: one change's run never
 * covers another's PR.
 */
export function withoutDelegatedPrs(prUrls: string[], state: GuardrailState, now: number): string[] {
  return prUrls.filter((prUrl) => !isPrDelegated(prUrl, state.prChanges?.[prUrl], state, now));
}
