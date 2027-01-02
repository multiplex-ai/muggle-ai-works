import { CYCLE_SCOPED_SKIP_CODES } from "../e2e-skip/constants.js";
import type { DeclaredSkip } from "../e2e-skip/types.js";
import { isE2eDelegationInFlight } from "./delegatedE2e.js";
import type { GuardrailState, RecordedRun } from "./types.js";

export const MAX_E2E_BLOCKS = 3;

/** Whether an accepted skip is an environment skip, the kind kept as the session's skip declaration. */
export function isEnvironmentSkip(skip: DeclaredSkip | null): skip is DeclaredSkip {
  return skip !== null && !CYCLE_SCOPED_SKIP_CODES.includes(skip.code);
}

/**
 * Keep an accepted environment skip so every PR in play can be settled with it.
 * A cycle-scoped skip is left out: it vouches for one commit range on the
 * working branch's PR, and settles that PR itself.
 */
export function applyE2eSkipDeclaration(state: GuardrailState, skip: DeclaredSkip | null): GuardrailState {
  if (!isEnvironmentSkip(skip)) return state;
  return { ...state, e2eSkipDeclaration: { code: skip.code, detail: skip.detail } };
}

/**
 * Whether an acceptance run is owed.
 *
 * Opening a PR owes one on its own, independent of unit tests: a change shipped
 * without a single unit run is exactly the one a reviewer has no other evidence
 * for. Only Muggle's PRs count, unless `isOrdinaryPrCovered` says the user
 * extended the gate to every PR. `unitTestsGreen` is recorded only for a pass
 * the gate covers.
 */
export function shouldRunE2E(state: GuardrailState, isOrdinaryPrCovered: boolean = false): boolean {
  const coveredPrs = isOrdinaryPrCovered ? state.prsHandled : (state.mugglePrs ?? []);
  const owed = state.unitTestsGreen === true || coveredPrs.length > 0;
  return owed && state.e2eRun !== true && state.e2eSkipped !== true;
}

// Starting muggle-test counts as a run because it may rightly find nothing to
// drive. Once an iOS run was tried there was something to drive, so from then on
// only a run that judges the app counts.
function applySkillStart(state: GuardrailState): GuardrailState {
  if (state.isIosRunUnjudged === true) return state;
  const isAlreadyRun = state.e2eRun === true && state.isE2eRunFromSkillStart !== true;
  return { ...state, e2eRun: true, e2eBlockCount: 0, isE2eRunFromSkillStart: !isAlreadyRun };
}

// Fold a recorded test run into the gate state, returning the same reference
// when nothing was recorded so the caller can skip a redundant write.
//
// A fresh unit-test pass re-arms the latch — it clears `e2eRun` so the gate
// fires again after the *latest* green unit run. Without the re-arm the first
// E2E of a long-lived session keeps the gate satisfied for every later round,
// so a watcher addressing a second round of review comments would change code,
// go unit-green, and end the turn with no fresh E2E.
//
// The re-arm must NOT touch `e2eBlockCount`. Same rule as the pr-terminal
// gate's offer-only reset (applyNextOptionsOffered in prTerminal.ts): only the
// satisfying event rewinds the counter. Unit tests re-run constantly —
// verification passes, review cycles — and when the reset rode along with the
// re-arm, every green run handed the gate a fresh 3-block budget and the
// "release after MAX_E2E_BLOCKS" escape never engaged (observed as ~25 nags in
// one session on changes with no browser surface to test). The counter resets
// only when an E2E run actually registers.
//
// An environment skip is deliberately NOT cleared by the re-arm: the reasons
// E2E can't run (no app to drive, CLI/library repo, no PR) don't change because
// more unit tests passed, so re-nagging every round is pure noise. That skip
// holds for the rest of the session. A cycle-scoped skip ("these commits
// touched no app logic") is the exception — the next green round is new
// commits, so the re-arm clears it, unless an environment skip already holds.
export function applyRecordedRun(state: GuardrailState, run: RecordedRun): GuardrailState {
  let next = state;
  if (run.unitTestPassed) {
    next = { ...next, unitTestsGreen: true, e2eRun: false, isIosRunUnjudged: undefined };
    if (next.e2eSkipCycleScoped === true) next = { ...next, e2eSkipped: false, e2eSkipCycleScoped: false };
  }
  if (run.isSkillStart) {
    next = applySkillStart(next);
  } else if (run.e2eRan) {
    next = { ...next, e2eRun: true, e2eBlockCount: 0, isE2eRunFromSkillStart: undefined, isIosRunUnjudged: undefined };
  } else if (run.isIosRunUnjudged && (next.e2eRun !== true || next.isE2eRunFromSkillStart === true)) {
    next = { ...next, e2eRun: false, isE2eRunFromSkillStart: undefined, isIosRunUnjudged: true };
  }
  if (run.e2eSkipped) {
    const isEnvironmentSkipHeld = next.e2eSkipped === true && next.e2eSkipCycleScoped !== true;
    next = { ...next, e2eSkipped: true, e2eSkipCycleScoped: !isEnvironmentSkipHeld && run.e2eSkipCycleScoped === true };
  }
  return next;
}

export enum E2eGateAction {
  Block = "block",
  Release = "release",
  None = "none",
}

export interface E2eGateDecision {
  action: E2eGateAction;
  blockCount: number;
}

// Decide what the Stop hook does when the turn is about to end.
//
// - `None`   — no E2E owed (tests weren't green, or a real E2E run was recorded),
//              or a background acceptance-tester is running it. Blocking then
//              would steer the main session into a second browser run alongside
//              the agent's.
// - `Block`  — force the turn to continue so E2E runs; increments blockCount.
// - `Release`— blocked MAX_E2E_BLOCKS times already; stop nagging and allow the
//              turn to end so a genuinely un-runnable E2E can't trap the session.
export function e2eGateDecision(
  state: GuardrailState,
  maxBlocks: number = MAX_E2E_BLOCKS,
  now: number = Date.now(),
  isOrdinaryPrCovered: boolean = false,
): E2eGateDecision {
  const blockCount = state.e2eBlockCount ?? 0;
  if (!shouldRunE2E(state, isOrdinaryPrCovered) || isE2eDelegationInFlight(state, now)) {
    return { action: E2eGateAction.None, blockCount: blockCount };
  }
  if (blockCount >= maxBlocks) return { action: E2eGateAction.Release, blockCount: blockCount };
  return { action: E2eGateAction.Block, blockCount: blockCount + 1 };
}
