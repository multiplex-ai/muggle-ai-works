import { spawn, spawnSync } from "child_process";
import { readFileSync, rmSync } from "fs";
import { freemem } from "os";
import { dirname, join } from "path";
import {
  isMuggleWorkMarked,
  markMuggleWorkActive,
  readE2eShellBlockCount,
  readState,
  readWalkthroughScan,
  writeE2eStopVerdict,
  writeWalkthroughScan,
  readPrStateScan,
  writePrStateScan,
  takeSyncHookOutput,
  writeSyncHookOutput,
  readReconciledRecord,
  writeReconciledRecord,
} from "./sessionState.js";
import { isBackgroundJob, startBackgroundJob } from "./backgroundJob.js";
import { commitDeferredSessionState, commitStateMutation } from "./stateCommit.js";
import { detectPrOpened } from "./prOpened.js";
import {
  detectPrTerminal,
  detectPrReopened,
  closingMessageAsksUser,
  closingMessageOffersNextOptions,
  prTerminalGateDecision,
} from "./prTerminal.js";
import { findActiveMuggleSlots } from "./muggleSlotActivity.js";
import {
  closingMessageEndsOnQuestion,
  isChatDecisionThisTurn,
  isDecisionCarriedThisTurn,
  questionGateDecision,
} from "./questionGate.js";
import {
  ASK_QUESTION_DENY_REASON,
  CHAT_QUESTION_DENY_REASON,
  AUTO_E2E_TEST_PREFERENCE_KEY,
  CAPABILITY_CLAIM_TRANSCRIPT_TAIL_BYTES,
  POST_PR_VISUAL_WALKTHROUGH_PREFERENCE_KEY,
  MAX_DEBUG_BLOCKS,
  MAX_PR_TERMINAL_BLOCKS,
  MAX_QUESTION_GATE_BLOCKS,
  MAX_REPLY_BLOCKS,
  MAX_STAGE_BLOCKS,
  MAX_WALKTHROUGH_BLOCKS,
  MAX_WATCH_BLOCKS,
  MAX_BUILD_BLOCKS,
  MUGGLE_DO_COMMAND_NAMES,
  MUGGLE_DO_STAGES_AFTER_BUILD,
  MUGGLE_DO_STAGES_BEFORE_BUILD,
  NEXT_OPTIONS_OFFER_TOOL_NAMES,
  WATCH_HOLD_PHRASE_PREFIX,
  WATCH_HOLD_TRANSCRIPT_TAIL_BYTES,
  BUILD_HOLD_PHRASE_PREFIX,
  REAPED_WORK_TRANSCRIPT_TAIL_BYTES,
  REWAKE_HOOK_EVENTS,
  REWAKE_OUTCOME_POLL_MS,
  REWAKE_OUTCOME_WAIT_MS,
  REWAKE_SUBCOMMAND,
  REWAKE_TRANSCRIPT_TAIL_BYTES,
  RECONCILE_REPLAY_TIMEOUT_MS,
  SKIP_DECLARED_FOR_ANOTHER_CHANGE_REASON,
  WATCH_GATE_SUBCOMMAND,
  WATCH_SCAN_REWAKE_PREFIX,
  TASTE_CHECK_DELIVER_SUBCOMMAND,
  TASTE_CHECK_GATE_SUBCOMMAND,
  TASTE_CHECK_GATE_TIMEOUT_MS,
  WATCH_SCAN_WAIT_MS,
} from "./constants.js";
import { detectFalseCapabilityClaim, lastAssistantText } from "./capabilityClaim.js";
import {
  detectShellStageReads,
  isSkillTreeMarkdown,
  isStageSkipMarker,
  resolvePluginSkillsRoot,
  resolveSkillNameFromToolInput,
  resolveSkillStagePaths,
  stageGateDecision,
  stageLabel,
  unreadMandatoryStages,
} from "./mandatoryStages.js";
import {
  classificationGateDecision,
  detectClassifiedTestCaseId,
  isClassificationSkipMarker,
} from "./preExecutionClassification.js";
import { resolveUpgradeReminder } from "./upgradeReminder.js";
import {
  debugGateDecision,
  detectDebugEvidenceRunIds,
  detectFailedRunId,
  isDebugSkipMarker,
  undebuggedFailedRuns,
} from "./debugPath.js";
import { isTestCommand, testsPassed, isE2ERun } from "./testsGreen.js";
import { e2eGateDecision, E2eGateAction, isEnvironmentSkip, MAX_E2E_BLOCKS, shouldRunE2E } from "./shouldRunE2E.js";
import { buildE2eOwedReason } from "./e2eOwedReason.js";
import {
  findUnwatchedHandledPrs,
  prsAwaitingStateScan,
  prsDeferredForStateScan,
  resolveOwedWatchPrs,
  scanProviderPrStates,
  watchGateDecision,
  isWatchSkipMarker,
} from "./watchArmed.js";
import {
  applyWatchHolds,
  findOwedWatchWork,
  heldPrNumbersIn,
  watchFollowThroughDecision,
} from "./watchFollowThrough.js";
import {
  recordCiCaughtAtTurnEndWatchQos,
  recordPrOpenedWatchQos,
  recordWatchMissedWatchQos,
  recordWatchSkippedWatchQos,
} from "./watchQos.js";
import {
  resolvePreferenceValue,
  resolveUserPreferenceValue,
  resolveWatchPreferences,
} from "../pr-watch/watchPreferences.js";
import { ALWAYS_PREFERENCE_VALUE } from "../pr-watch/constants.js";
import { isChatReachable } from "../pr-decision/chatReachability.js";
import { resolveChannelPreference } from "../pr-decision/decisionPreferences.js";
import { readFileTail } from "../transcript/userTurns.js";
import { buildFollowthroughDecision, isBuildSkipMarker } from "./buildFollowthrough.js";
import {
  applyBuildHolds,
  buildAfterDesignDecision,
  findOwedDesignBuilds,
  heldBuildPrNumbersIn,
  readChatLedger,
} from "./buildAfterDesign.js";
import { findReapedWorkEpisode, reapedWorkBlockReason, reapedWorkDecision, waitForFreeMemoryCommand } from "./reapedWork.js";
import { detectWalkthroughPost, detectWalkthroughPostTargets, isWalkthroughSkipMarker } from "./walkthroughPosted.js";
import {
  withoutPostedPrs,
  defaultPrWalkthroughLookup,
  isWalkthroughGateArmed,
  isWalkthroughScanCurrent,
  scanForOwedWalkthroughs,
  walkthroughGateDecision,
} from "./walkthroughOwed.js";
import { detectBackgroundDelegation, isBuildDelegationInFlight, withoutDelegatedPrs } from "./delegatedE2e.js";
import { isPrCoveredBySkip, isPrOfSkipChange, prsOfSkipChange } from "./skipScope.js";
import { resolveOpenedPrChange, resolveTreeChange } from "./changeIdentity.js";
import { isExtendedToOrdinaryWork, isWalkthroughExpected, prsOwingWatch, resolveWalkthroughScope } from "./ownership/gateScope.js";
import {
  isMuggleAgentCall,
  isMugglePrEnd,
  isMugglePrOpen,
  isMugglePrPublish,
  isMuggleShellWork,
  isMuggleUse,
  isPrTracked,
} from "./ownership/muggleWork.js";
import { BUILD_CYCLE_ENTRY_STAGE, WATCH_ARM_COMMAND } from "./ownership/constants.js";
import { detectFinishedRun } from "./finishedRun.js";
import { findProgressPrUrls } from "./wavePrs.js";
import { parseProgressCase } from "../pr-walkthrough/progress.js";
import {
  isWalkthroughSettledOnPr,
  noteE2eCaseFinished,
  noteE2eRunStarted,
  reserveWalkthroughComment,
  settleWalkthroughCommentAsSkipped,
  settleWalkthroughCommentForNoAppLogicChange,
  updateEachDistinctPr,
} from "../pr-walkthrough/reserve.js";
import { CYCLE_SCOPED_SKIP_CODES, E2E_SKIP_CODES, NON_APP_PATH_SUMMARY } from "../e2e-skip/constants.js";
import { explainRejection } from "../e2e-skip/resolveSkip.js";
import { E2eSkipCode, type DeclaredSkip } from "../e2e-skip/types.js";
import { judgeE2eSkip } from "./skipReason.js";
import { evaluateWalkthroughHeadingPost } from "./walkthroughHeadingGate.js";
import {
  commentReplyGateDecision,
  detectConfirmedReplies,
  detectUnansweredThreads,
  isReplySkipMarker,
  overdueThreads,
  resolveSlotForPr,
  threadForReplyTarget,
  deferredCommentIds,
} from "./commentReply.js";
import { commitThread, readLedger } from "./ledger/store.js";
import { claimThread, coverComments, refreshHumanComments, uncoveredComments } from "./ledger/obligations.js";
import { detectBuildIntent, isEvalRepairRequest, isMuggleDoForwardInvocation } from "./detectBuildIntent.js";
import { callFailed } from "./callOutcome.js";
import { flattenToolResponse } from "./toolResponse.js";
import { evaluateReportPost } from "./reportGate.js";
import { evaluateReviewThreadResolve } from "./reviewThreadResolve.js";
import { evaluateDraftPr } from "./draftPr.js";
import { evaluateLeaseBypass } from "./leaseBypass.js";
import { HostId } from "../../packages/mcps/src/shared/hosts/types.js";
import { allowPermission, envelope, blockStop, denyTool, mergeHookOutputs } from "./emit.js";
import { PreferenceKey, PreferenceValue } from "../../packages/mcps/src/shared/preferences-types.js";
import { normalizeHookInput } from "./hookInput.js";
import { findSyncHookOutcome, payloadDigest, rewakeMessage, transcriptAnchor } from "./rewake.js";
import { findCancelledRecorderEvents, recorderSubcommands } from "./reconcile.js";
import { resolveHookHost, skillInvocation } from "./hookHost.js";
import { isShellToolCall } from "./shellTool.js";
import { enforceHookChildProcessDeadline } from "../hook-budget/childProcessBudget.js";
import { getDataDir } from "../../packages/mcps/src/shared/data-dir.js";
import { setTasteCheckMarker, takeTasteCheckTurnEndOutcome, writeTasteCheckRequest } from "../taste-check/check-ledger-store.js";
import { getTasteCheckSessionPaths } from "../taste-check/check-paths.js";
import { TASTE_CHECK_REWAKE_POLL_MS, TASTE_CHECK_REWAKE_WAIT_MS, TASTE_CHECK_SCRIPT_NAME } from "../taste-check/constants.js";
import { TasteCheckCommand, TasteCheckTrigger } from "../taste-check/types.js";
import {
  type GuardrailState,
  CommentReplyGateAction,
  DebugGateAction,
  PrTerminalGateAction,
  QuestionGateAction,
  StageGateAction,
  WalkthroughGateAction,
  WatchGateAction,
  WatchFollowThroughAction,
  ReapedWorkAction,
  OwedWatchWorkKind,
  BuildFollowthroughAction,
  BuildAfterDesignAction,
  GuardrailBackgroundJob,
  StateMutationKind,
  SyncHookOutcome,
  type ChangeIdentity,
  type HookInput,
  type OwedWatchWork,
  type OwedDesignBuild,
  type ToolOutcomeMutation,
} from "./types.js";

function readStdinText(): string {
  try {
    return readFileSync(0, "utf-8");
  } catch {
    return "";
  }
}

function parseHookInput(rawHookPayload: string): HookInput {
  try {
    return normalizeHookInput(JSON.parse(rawHookPayload));
  } catch {
    return {};
  }
}

const host: HostId = resolveHookHost();
const sub = process.argv[2];
// A background job runs detached and a rewake companion runs async, so nothing waits on either and their lookups keep
// their full timeouts.
if (!isBackgroundJob(sub) && sub !== REWAKE_SUBCOMMAND) enforceHookChildProcessDeadline();
const rawPayload = readStdinText();
const input = parseHookInput(rawPayload);
const sessionId = input.session_id ?? "unknown";

/**
 * Record that a Stop gate has spent its block budget.
 *
 * Every gate runs on every turn end and pre-filters on the session state file.
 * Nothing in that file changes when a gate releases, so a released gate keeps
 * cold-starting Node for the rest of the session — and the walkthrough gate
 * keeps making provider calls — to return "{}" every time. Stamping the release
 * is what lets the pre-filter fall through in shell instead.
 */
function releaseGate(field: keyof GuardrailState): string {
  // A stamp already set commits nothing: the wrapper pre-filter short-circuits
  // from the next turn on, but a handler invoked directly must not keep
  // rewriting state — that is the churn this stamp exists to end.
  commitStateMutation(sessionId, { kind: StateMutationKind.Fields, fields: { [field]: true } });
  return "{}";
}

/** Record a Stop gate's running block count, which its next turn end reads to escalate and finally release. */
function recordGateBlock(field: keyof GuardrailState, blockCount: number): void {
  commitStateMutation(sessionId, { kind: StateMutationKind.Fields, fields: { [field]: blockCount } });
}

/** A Muggle skill invocation as the firing host spells it — see skillInvocation. */
function muggleSkill(slashCommand: string): string {
  return skillInvocation(slashCommand, host);
}

/** Whether a muggle-do slot is active for this session or its working tree: questions then go on the PR. */
function isMuggleSlotActive(): boolean {
  return findActiveMuggleSlots(sessionId, input.cwd).length > 0;
}

/** Whether the session is doing Muggle work: a Muggle skill invoked since the user's last prompt, or an active slot. */
function isMuggleWorkActive(): boolean {
  return isMuggleWorkMarked(sessionId) || isMuggleSlotActive();
}

/**
 * Whether chat questions are barred: the user's own preferences file sets `chatQuestions=never` and the session is
 * doing Muggle work. A session that merely has the plugin installed keeps its host's questions and prompts.
 */
function isChatQuestionBarred(): boolean {
  return resolveUserPreferenceValue(PreferenceKey.ChatQuestions) === PreferenceValue.Never && isMuggleWorkActive();
}

// Codex offers its structured question tool only in some modes, so there the
// next-options offer is the question the turn closes on. While a muggle-do slot
// is active the session asks nothing at all — an AskUserQuestion is denied, and a
// pending one would hold the turn while the watcher goes unanswered — so there
// the offer is a numbered list in the closing message, which is the only exit.
function isOfferAskedInClosingMessage(): boolean {
  return host === HostId.Codex || isMuggleSlotActive() || isChatQuestionBarred();
}

// Under chatQuestions=never even Codex's closing question is barred, so the offer is the numbered list everywhere.
function isOfferAQuestion(): boolean {
  return host === HostId.Codex && !isChatQuestionBarred();
}

function nextOptionsOfferMethod(isAskedInClosingMessage: boolean): string {
  if (isOfferAQuestion()) return "by asking them in your closing message (request_user_input where it is available)";
  return isAskedInClosingMessage
    ? "as a numbered list in your closing message, posted on the PR as its closing comment too — not as a question: " +
        "a muggle-do slot is active or chatQuestions=never, so the session asks nothing and an AskUserQuestion is denied"
    : "via AskUserQuestion";
}

function closingMessageCarriesOffer(closingMessage: string): boolean {
  return isOfferAQuestion() ? closingMessageAsksUser(closingMessage) : closingMessageOffersNextOptions(closingMessage);
}

/** The PRs opened this session that owe a watch and have no live one. */
function unwatchedPrs(state: GuardrailState): string[] {
  return findUnwatchedHandledPrs(prsOwingWatch(state));
}

/** Whether the E2E gate covers PRs that are not Muggle's, which only the user's own `autoE2ETest=always` does. */
function isE2eExtendedToOrdinaryPrs(): boolean {
  return isExtendedToOrdinaryWork(PreferenceKey.AutoE2ETest);
}

// Asking for a watch is what makes a hand-made PR Muggle's, and the arm is the moment that is certain.
function claimWatchedPrs(): string {
  const state = readState(sessionId);
  const watchedPrUrls = state.prsHandled.filter(isPrTracked);
  if (watchedPrUrls.length === 0) return "{}";
  renderE2eStopVerdict(commitStateMutation(sessionId, { kind: StateMutationKind.MugglePrs, prUrls: watchedPrUrls }, state));
  return "{}";
}

function prOpened(): string {
  const url = detectPrOpened(input);
  if (!url) return WATCH_ARM_COMMAND.test(input.tool_input?.command ?? "") ? claimWatchedPrs() : "{}";
  const stateBefore = readState(sessionId);
  if (stateBefore.prsHandled.includes(url)) return "{}";
  const prChange = resolveOpenedPrChange(input.tool_input?.command ?? "", url, input.cwd);
  // Recorded as handled in the same commit, and a new PR has not been checked
  // for a walkthrough or a skip's record yet, so the gate re-arms for it.
  const stateAfterOpen = commitStateMutation(sessionId, {
    kind: StateMutationKind.PrOpened,
    prUrl: url,
    prChange: prChange,
    mugglePrUrls: [
      ...stateBefore.prsHandled.filter(isPrTracked),
      ...(isMugglePrOpen(input, stateBefore, url, prChange) ? [url] : []),
    ],
  });
  const isWatchExpected = prsOwingWatch(stateAfterOpen).includes(url);
  if (isWatchExpected) recordPrOpenedWatchQos(url, host, stateAfterOpen.watchSkipped === true);
  // Only a skip verified for this PR's repo and branch vouches for it; a PR of
  // any other change owes its own run or skip.
  renderE2eStopVerdict(stateAfterOpen);
  const slotNote = isWalkthroughExpected(stateAfterOpen, url) ? startWalkthroughSlot(stateAfterOpen, url) : "";
  if (isWalkthroughGateArmed(stateAfterOpen)) {
    startBackgroundJob(GuardrailBackgroundJob.ScanWalkthroughs, [sessionId], input.cwd);
  }
  // A PR that is neither Muggle's nor covered by the user's own preferences is recorded and nothing more.
  if (!isWatchExpected && slotNote === "") return "{}";
  const watchNote = isWatchExpected
    ? `Per the autoWatchPR preference, a muggle-pr-followup watcher should handle its incoming reviews. ` +
      `If autoWatchPR=always, start it now by invoking ${muggleSkill("/muggle:muggle-pr-followup")} with the PR URL; ` +
      `if =ask, offer it to the user; if =never, do nothing.`
    : "";
  return envelope("PostToolUse", `A pull request was just opened: ${url}\n${slotNote}${watchNote}`, host);
}

/**
 * Starts filling a just-opened PR's walkthrough comment.
 * @returns the note telling the model what state that comment is in.
 */
function startWalkthroughSlot(state: GuardrailState, url: string): string {
  const declaredSkip = isPrCoveredBySkip(state, url) ? state.e2eSkipDeclaration : undefined;
  // A skip accepted before the PR existed is written straight into the slot,
  // so the PR never shows an empty placeholder for a decision already made.
  // Otherwise the slot is
  // reserved at open rather than at post time: a PR whose slot exists from the
  // first minute shows reviewers that evidence is coming, and gives both the
  // Stop gate and the CI check one fixed comment to settle instead of guessing
  // which of a thread's comments was meant to carry the walkthrough.
  if (declaredSkip) {
    startBackgroundJob(GuardrailBackgroundJob.SettleWalkthroughSkipped, [url, declaredSkip.code, declaredSkip.detail]);
  } else {
    startBackgroundJob(GuardrailBackgroundJob.ReserveWalkthroughComment, [url]);
  }
  return declaredSkip
    ? `Its Muggle AI visual-walkthrough comment is being settled with the E2E skip already recorded this ` +
      `session (${declaredSkip.code}); the turn cannot end until the PR shows it.\n`
    : `Its Muggle AI visual-walkthrough comment is being reserved. When every path the PR changes is ` +
      `${NON_APP_PATH_SUMMARY}, it opens already settled as skipped (${E2eSkipCode.NoAppLogicChange}) and ` +
      `needs nothing more. Otherwise settle it with the E2E run of this PR's own change (a wave's PRs share ` +
      `one run; any other PR gets its own), or by recording why E2E does not apply from this PR's working tree.\n`;
}

function prTerminal(): string {
  // Reopen first: it retracts a close, so a close+reopen within one tool output
  // must settle as open rather than arming a handoff for a live change.
  const reopenedPrNumber = detectPrReopened(input);
  if (reopenedPrNumber !== null) {
    commitStateMutation(sessionId, { kind: StateMutationKind.PrReopened, prNumber: reopenedPrNumber }, readState(sessionId));
    return "{}";
  }
  const terminalEvent = detectPrTerminal(input);
  if (!terminalEvent) return "{}";
  const state = readState(sessionId);
  if (!terminalEvent.isWatchReport && !isMugglePrEnd(input, state, terminalEvent)) return "{}";
  // Unchanged means the handoff is already armed or done for this PR, so there is nothing to announce.
  const terminalMutation = { kind: StateMutationKind.PrTerminal, prNumber: terminalEvent.prNumber } as const;
  if (commitStateMutation(sessionId, terminalMutation, state) === state) return "{}";
  const ctx =
    `PR #${terminalEvent.prNumber} went terminal (${terminalEvent.verdict}). Run the post-merge handoff now: ` +
    `finalize the watcher slot, tear down per autoCleanup, then OFFER NEXT OPTIONS to the user ` +
    `${nextOptionsOfferMethod(isOfferAskedInClosingMessage())} — release, queued work, deferred items. ` +
    `The stop gate holds until the offer runs.`;
  return envelope("PostToolUse", ctx, host);
}

function offerRan(): string {
  if (!(NEXT_OPTIONS_OFFER_TOOL_NAMES as readonly string[]).includes(input.tool_name ?? "")) return "{}";
  // Under an active slot the closing message is the only offer; a question tool that got through is not one.
  if ((host !== HostId.Codex && isMuggleSlotActive()) || isChatQuestionBarred()) return "{}";
  commitStateMutation(sessionId, { kind: StateMutationKind.NextOptionsOffered }, readState(sessionId));
  return "{}";
}

function terminalGate(): string {
  const pendingState = readState(sessionId);
  const isAskedInClosingMessage = isOfferAskedInClosingMessage();
  // Where the offer is the closing question rather than a tool call, the turn
  // that asks it is the offer: the gate's only exit, applied at the turn end.
  const state =
    isAskedInClosingMessage && closingMessageCarriesOffer(closingAssistantText())
      ? commitStateMutation(sessionId, { kind: StateMutationKind.NextOptionsOffered }, pendingState)
      : pendingState;
  const decision = prTerminalGateDecision(state);
  if (decision.action === PrTerminalGateAction.Release) return releaseGate("terminalReleased");
  if (decision.action !== PrTerminalGateAction.Block) return "{}";
  recordGateBlock("terminalBlockCount", decision.blockCount);
  const pendingPrList = (state.terminalPending ?? []).map((prNumber) => `#${prNumber}`).join(", ");
  // Full instruction once; repeats are one line (same rationale as e2eGate).
  const reason =
    decision.blockCount === 1
      ? `Do not end the turn yet. PR ${pendingPrList} went terminal (merged/closed) but the post-merge ` +
        `handoff has not run. Finalize the watcher slot, tear down per autoCleanup, then offer next ` +
        `options to the user ${nextOptionsOfferMethod(isAskedInClosingMessage)} — release, queued work, ` +
        `deferred items. Only that offer clears this gate.`
      : `Post-merge handoff still owed for PR ${pendingPrList} (reminder ${decision.blockCount}/${MAX_PR_TERMINAL_BLOCKS}): ` +
        `finalize + tear down, then offer the next options ${nextOptionsOfferMethod(isAskedInClosingMessage)}.`;
  return blockStop(reason, host);
}

/**
 * Starts the walkthrough scan when a commit arms the gate, or after a post while it is armed, so the turn end
 * that follows reads a finished scan that saw the post.
 */
function startWalkthroughScanOnGateArming(
  stateBefore: GuardrailState,
  committed: GuardrailState,
  hasPosted: boolean = false,
): void {
  if (isWalkthroughGateArmed(committed) && (hasPosted || !isWalkthroughGateArmed(stateBefore))) {
    startBackgroundJob(GuardrailBackgroundJob.ScanWalkthroughs, [sessionId], input.cwd);
  }
}

/** The change an acceptance run in this call tested: the one checked out in the tree the run names, else the session's. */
function resolveTestedChange(): ChangeIdentity | undefined {
  return isE2ERun(input) ? resolveTreeChange(input.tool_input?.cwd ?? input.cwd) : undefined;
}

function committedEvalRepair(state: GuardrailState, command: string): boolean {
  // A score report, a test pass or a failed commit does not create a PR obligation.
  if (host !== HostId.Codex || !state.evalRepairPending || state.muggleBuildEntered) return false;
  if (!/(?:^|[;&|\n])\s*git\s+(?:-C\s+(?:"[^"]+"|'[^']+'|\S+)\s+)?commit\b/i.test(command)) return false;
  return /^\[[^\]\r\n]+ [0-9a-f]{7,64}\] /m.test(flattenToolResponse(input.tool_response))
    && resolvePreferenceValue(PreferenceKey.AutoRouteBuildToMuggleDo) === PreferenceValue.Always
    && resolvePreferenceValue(PreferenceKey.AutoCreatePR) === PreferenceValue.Always;
}

function recordTests(): string {
  const cmd = input.tool_input?.command ?? "";
  const stateBefore = readState(sessionId);
  if (committedEvalRepair(stateBefore, cmd)) {
    commitStateMutation(sessionId, {
      kind: StateMutationKind.Fields, fields: { muggleBuildEntered: true, evalRepairPending: false },
    });
  }
  const judgedSkip = judgeE2eSkip(input, stateBefore);
  const acceptedSkip = judgedSkip?.accepted ? judgedSkip.skip : null;
  const skipCheckout = (judgedSkip?.accepted ? judgedSkip.checkout : undefined) ?? input.cwd;
  const walkthroughPosted = detectWalkthroughPost(input);
  // A cycle-scoped skip is never kept as the declaration, so only an
  // environment skip may move the declaration's change to its checkout's.
  const isDeclaredHere = isEnvironmentSkip(acceptedSkip);
  // A pass on ordinary work must leave no trace: recording it would also re-arm the gate for a Muggle PR already tested.
  const isUnitTestPass = isTestCommand(cmd) && testsPassed(input) && (isE2eExtendedToOrdinaryPrs() || isMuggleShellWork(input));
  // Every input is captured now, the post's time included, so a commit deferred
  // past a contended lock records exactly what this one would have.
  const outcome: ToolOutcomeMutation = {
    kind: StateMutationKind.ToolOutcome,
    run: {
      unitTestPassed: isUnitTestPass,
      e2eRan: isE2ERun(input),
      e2eSkipped: acceptedSkip !== null,
      e2eSkipCycleScoped: acceptedSkip !== null && CYCLE_SCOPED_SKIP_CODES.includes(acceptedSkip.code),
    },
    acceptedSkip: acceptedSkip,
    skipVerifiedChange: isDeclaredHere ? resolveTreeChange(skipCheckout) : undefined,
    isWatchSkip: isWatchSkipMarker(cmd),
    isBuildSkip: isBuildSkipMarker(cmd),
    isWalkthroughPosted: walkthroughPosted,
    walkthroughPostedAt: Date.now(),
    walkthroughPostTargets: walkthroughPosted ? detectWalkthroughPostTargets(input) : [],
    isWalkthroughSkip: isWalkthroughSkipMarker(cmd),
    failedRunId: detectFailedRunId(input),
    testedChange: resolveTestedChange(),
  };
  // Committed under the store's lock: other observers write the session's state
  // concurrently, and of two unlocked read-modify-writes the later erases the
  // earlier. A skill emit's E2E run is skillStages' to record, not this hook's.
  const next = commitStateMutation(sessionId, outcome);
  if (outcome.isWatchSkip && stateBefore.watchSkipped !== true) {
    recordWatchSkippedWatchQos(unwatchedPrs(next), host);
  }
  if (outcome.run.unitTestPassed) renderE2eStopVerdict(next);
  startWalkthroughScanOnGateArming(stateBefore, next, walkthroughPosted);
  if (acceptedSkip) recordSkipReasonOnPrs(next, acceptedSkip, skipCheckout);
  // A rejected declaration is the moment the session is still trying to skip,
  // so it is the moment worth answering — naming the failed check here is what
  // stops the next attempt being the same excuse in different words.
  if (judgedSkip && !judgedSkip.accepted) {
    return envelope("PostToolUse", explainRejection(judgedSkip), host);
  }
  return "{}";
}

// A skip that only ever reaches session state is invisible the moment the
// session ends: the PR keeps an empty slot, and a reviewer cannot tell a
// deliberate skip from a cycle that forgot. Writing the stated reason into the
// designated comment is what makes the declaration outlive the session and what
// lets the CI check settle.
//
//
// Every code is verified in the working tree, so the claim is true only of that
// tree's change — its repo and checked-out branch: the PRs opened for it, and
// that branch's PR — in a watcher cycle usually opened by an earlier session,
// so not among the handled ones. Any other PR the session opened is a different
// change, often in another repo, with its own run still owed — or with an
// earlier skip's record, which this one must not overwrite.
function recordSkipReasonOnPrs(state: GuardrailState, skip: DeclaredSkip, checkout: string | undefined): void {
  if (skip.code === E2eSkipCode.NoAppLogicChange) {
    startBackgroundJob(GuardrailBackgroundJob.SettleWalkthroughNoAppLogicChange, [skip.detail], checkout);
    return;
  }
  for (const prUrl of prsOfSkipChange(state)) {
    startBackgroundJob(GuardrailBackgroundJob.SettleWalkthroughSkipped, [prUrl, skip.code, skip.detail]);
  }
  startBackgroundJob(GuardrailBackgroundJob.SettleBranchWalkthroughSkipped, [skip.code, skip.detail], checkout);
}

function recordDelegation(): string {
  const delegation = detectBackgroundDelegation(input, Date.now());
  if (delegation === null) return "{}";
  commitStateMutation(sessionId, {
    kind: StateMutationKind.E2eDelegation,
    delegation: delegation,
  });
  return "{}";
}

function skillStages(): string {
  const skillName = resolveSkillNameFromToolInput(input.tool_input);
  if (!skillName) return "{}";
  markMuggleWorkActive(sessionId, isMuggleAgentCall(input));
  const stagePaths = resolveSkillStagePaths(skillName, resolvePluginSkillsRoot());
  const stateBefore = readState(sessionId);
  // A muggle-test emit is also an E2E run (the clean-SKIP verdict), committed
  // here with the skill so the emit has one writer and its skill, stages and
  // run land as one record.
  const next = commitStateMutation(sessionId, {
    kind: StateMutationKind.SkillInvocation,
    skillName: skillName,
    stagePaths: stagePaths,
    emittedRun: { unitTestPassed: false, e2eRan: isE2ERun(input), e2eSkipped: false, e2eSkipCycleScoped: false },
    testedChange: resolveTestedChange(),
    isBuildEntry: isMuggleDoForwardInvocation(`/${skillName} ${input.tool_input?.args ?? ""}`),
  });
  startWalkthroughScanOnGateArming(stateBefore, next);
  const unread = unreadMandatoryStages(next);
  // Injected at the moment of use, which is the only moment the requirement is
  // actionable: by the time the skill's steps are running, the step that needed
  // the stage file has already been improvised.
  const stageContext =
    unread.length === 0
      ? undefined
      : `The ${skillName} skill declares required reading: ${unread.map(stageLabel).join(", ")}. ` +
        `Read those files now, before working through the skill's steps — they carry mandatory steps ` +
        `SKILL.md only links to, and treating them as optional elaboration is how those steps get ` +
        `silently dropped. A Stop gate holds the turn open until they are opened.`;
  const upgradeReminder = resolveUpgradeReminder({
    skillName: skillName,
    toolName: input.tool_name,
    previousSkillName: stateBefore.lastInvokedSkillName,
  });
  const contextParts = [stageContext, upgradeReminder].filter((contextPart) => contextPart !== undefined);
  if (contextParts.length === 0) return "{}";
  return envelope("PostToolUse", contextParts.join("\n\n"), host);
}

// Muggle-do can be invoked with no task and take one from the conversation, so opening the forward pipeline's first
// stage enters the build too. A background run opens the same file for a build it already carries.
function isBuildCycleEntryRead(state: GuardrailState, readPaths: string[]): boolean {
  return (
    MUGGLE_DO_COMMAND_NAMES.includes(state.lastInvokedSkillName ?? "") &&
    readPaths.some((readPath) => BUILD_CYCLE_ENTRY_STAGE.test(readPath)) &&
    !isMuggleAgentCall(input) &&
    !isBuildDelegationInFlight(state, Date.now())
  );
}

function recordStageRead(): string {
  // A host with no Read tool opens stage files through the shell (Codex: `cat`,
  // `sed -n`), so a shell command that prints one is a read too. The pre-filter
  // matches a skills-tree path anywhere in the payload, so a Read's path is
  // checked here rather than trusted.
  const filePath = input.tool_input?.file_path;
  const readPaths = filePath
    ? [filePath].filter(isSkillTreeMarkdown)
    : isShellToolCall(input)
      ? detectShellStageReads(input.tool_input?.command ?? "", input.cwd)
      : [];
  if (readPaths.length === 0) return "{}";
  // A Read that errored opened nothing, so the stage it names is still unread.
  if (callFailed(input)) return "{}";
  const state = readState(sessionId);
  commitStateMutation(
    sessionId,
    {
      kind: StateMutationKind.StageReads,
      readPaths: readPaths,
      skillsRootDir: resolvePluginSkillsRoot(),
      isBuildEntry: isBuildCycleEntryRead(state, readPaths),
    },
    state,
  );
  return "{}";
}

function recordStageSignals(): string {
  const cmd = input.tool_input?.command ?? "";
  const state = readState(sessionId);
  commitStateMutation(
    sessionId,
    {
      kind: StateMutationKind.StageSignals,
      isStageSkip: isStageSkipMarker(cmd),
      isClassificationSkip: isClassificationSkipMarker(cmd),
      debugSkipCommand: isDebugSkipMarker(cmd) ? cmd : undefined,
      classifiedTestCaseId: detectClassifiedTestCaseId(input),
      // Matched against the runs owed as this hook read them; evidence for a run already debugged commits nothing.
      debugEvidenceRunIds: detectDebugEvidenceRunIds(input, undebuggedFailedRuns(state)),
    },
    state,
  );
  return "{}";
}

function classifyGate(): string {
  const decision = classificationGateDecision(readState(sessionId), input);
  if (!decision.deny) return "{}";
  const reason =
    `Test case ${decision.testCaseId} has no pre-execution classification this session. ` +
    `Run muggle-test Step 6f for it first: classify replay-vs-regen per ` +
    `_shared/failure-mode-handling.md §A, then emit one ` +
    `muggle-local-telemetry-event-emit with eventType "pre-execution-classification" for this ` +
    `test case. That step is what calls muggle-remote-test-script-list, which is the only place ` +
    `this run learns the test case has never passed or has failed repeatedly — cheap now, ` +
    `~5 minutes of browser time to rediscover after the fact. If this execution genuinely has ` +
    `no classification step (a single user-picked target), say why and run ` +
    `\`echo "MUGGLE_CLASSIFY_SKIP: <reason>"\` — that records the skip for the rest of the session.`;
  return denyTool(reason, host);
}

// Marked before the run rather than after it, so a reviewer opening the PR
// mid-run reads that the walkthrough is about to change instead of taking the
// previous run for this head's. The PR is the one on the branch of the tree
// under test, which in a worktree cycle is not the session's own directory —
// plus every member's PR when that tree is part of a wave tested as one stack.
function walkthroughRerunNotice(): string {
  startBackgroundJob(GuardrailBackgroundJob.NoteWalkthroughRerun, [], input.tool_input?.cwd ?? input.cwd);
  return "{}";
}

// Each case's result lands on the PR as its run finishes, not when the whole
// batch reports, so a long run shows its progress to a reviewer watching it.
function walkthroughProgressUpdate(): string {
  const finished = detectFinishedRun(input);
  if (finished) {
    startBackgroundJob(
      GuardrailBackgroundJob.NoteWalkthroughProgress,
      [JSON.stringify(finished)],
      input.tool_input?.cwd ?? input.cwd,
    );
  }
  return "{}";
}

function stageGate(): string {
  const state = readState(sessionId);
  const decision = stageGateDecision(state, unreadMandatoryStages(state));
  if (decision.action === StageGateAction.Release) return releaseGate("stageReleased");
  if (decision.action !== StageGateAction.Block) return "{}";
  recordGateBlock("stageBlockCount", decision.blockCount);
  const stageList = decision.unread.map(stageLabel).join(", ");
  // Full instruction once; repeats are one line (same rationale as e2eGate).
  const reason =
    decision.blockCount === 1
      ? `Do not end the turn yet. A skill invoked this session declares mandatory stages that were ` +
        `never opened: ${stageList}. Read them and carry out what they require — they are steps, ` +
        `not background reading, and SKILL.md only links to them. If they genuinely do not apply ` +
        `to this run, say why and run \`echo "MUGGLE_STAGE_SKIP: <reason>"\` — that records the ` +
        `skip and keeps this gate quiet for the rest of the session.`
      : `Mandatory stages still unread (reminder ${decision.blockCount}/${MAX_STAGE_BLOCKS}): ${stageList}. ` +
        `Read them, or record a legitimate skip via \`echo "MUGGLE_STAGE_SKIP: <reason>"\`.`;
  return blockStop(reason, host);
}

function debugPathGate(): string {
  const state = readState(sessionId);
  const decision = debugGateDecision(state);
  if (decision.action === DebugGateAction.Release) return releaseGate("debugReleased");
  if (decision.action !== DebugGateAction.Block) return "{}";
  recordGateBlock("debugBlockCount", decision.blockCount);
  const runList = decision.undebugged.join(", ");
  // Full instruction once; repeats are one line (same rationale as e2eGate).
  const reason =
    decision.blockCount === 1
      ? `Do not end the turn yet. These runs failed and never went through the debug path: ${runList}. ` +
        `muggle-test Step 7C makes that mandatory — route each through _shared/debug-failed-run.md: ` +
        `gather the attempted steps and the failing screenshot, diagnose the bucket per ` +
        `_shared/failure-mode-handling.md §B/§C with its classified telemetry emit, and present the ` +
        `offer in which "give feedback & rerun" is always available. A summarized-and-dropped failure ` +
        `is the run a reviewer most needs to see. If a run genuinely cannot be debugged, run ` +
        `\`echo "MUGGLE_DEBUG_SKIP: <runId> <reason>"\` — that clears just that run.`
      : `Failed runs still owe the debug path (reminder ${decision.blockCount}/${MAX_DEBUG_BLOCKS}): ${runList}. ` +
        `Route each through _shared/debug-failed-run.md, or record a legitimate skip via ` +
        `\`echo "MUGGLE_DEBUG_SKIP: <runId> <reason>"\`.`;
  return blockStop(reason, host);
}

function e2eOwedReason(blockCount: number): string {
  return buildE2eOwedReason({
    blockCount: blockCount,
    maxBlocks: MAX_E2E_BLOCKS,
    autoE2ETest: resolvePreferenceValue(AUTO_E2E_TEST_PREFERENCE_KEY),
    postPRVisualWalkthrough: resolvePreferenceValue(POST_PR_VISUAL_WALKTHROUGH_PREFERENCE_KEY),
    isE2eMandatedByUser: resolveUserPreferenceValue(AUTO_E2E_TEST_PREFERENCE_KEY) === ALWAYS_PREFERENCE_VALUE,
    muggleTestSkill: muggleSkill("/muggle:muggle-test"),
    walkthroughSkill: muggleSkill("/muggle:muggle-pr-visual-walkthrough"),
  });
}

/** Render the owed-E2E block ahead of the turn end, so guardrail-e2e-gate.sh can return it without Node. */
function renderE2eStopVerdict(state: GuardrailState): void {
  if (!shouldRunE2E(state, isE2eExtendedToOrdinaryPrs())) return;
  writeE2eStopVerdict(sessionId, MAX_E2E_BLOCKS, blockStop(e2eOwedReason(1), host));
}

function e2eGate(): string {
  const state = readState(sessionId);
  // The shell's blocks spend the same budget, so the release still lands after MAX_E2E_BLOCKS in all.
  const shellBlockCount = readE2eShellBlockCount(sessionId);
  const decision = e2eGateDecision(
    { ...state, e2eBlockCount: (state.e2eBlockCount ?? 0) + shellBlockCount },
    MAX_E2E_BLOCKS,
    Date.now(),
    isE2eExtendedToOrdinaryPrs(),
  );
  // The release only frees the session. The PR's comment stays at the stage it
  // reached, so a reviewer still sees it waiting on the feasibility check or
  // the run, and the walkthrough check stays unsettled.
  if (decision.action === E2eGateAction.Release) return releaseGate("e2eReleased");
  if (decision.action === E2eGateAction.None) return "{}";
  recordGateBlock("e2eBlockCount", decision.blockCount - shellBlockCount);
  renderE2eStopVerdict(state);
  // Full instruction once; repeats are one line. The first block already
  // taught the model both exits, so repeating the paragraph is pure noise.
  return blockStop(e2eOwedReason(decision.blockCount), host);
}

function watchGate(): string {
  const stateBefore = readState(sessionId);
  // A session from before ownership was recorded has it settled here once, so the pre-filter can answer from then on.
  const state =
    stateBefore.mugglePrs === undefined
      ? commitStateMutation(sessionId, { kind: StateMutationKind.MugglePrs, prUrls: stateBefore.prsHandled.filter(isPrTracked) })
      : stateBefore;
  const unwatchedPrUrls = unwatchedPrs(state);
  const prStateScan = readPrStateScan(sessionId);
  // A provider lookup outlasts a hook, so a detached scan runs it; a PR it has
  // not answered yet is deferred to the Stop companion (rewake) or the next turn end.
  if (state.watchSkipped !== true && prsAwaitingStateScan(unwatchedPrUrls, state, prStateScan).length > 0) {
    startBackgroundJob(GuardrailBackgroundJob.ScanWatchPrStates, [sessionId]);
  }
  // A PR awaiting its own background run is armed at Stage 8, once that run reports and its repair loop clears.
  const owedWatchPrUrls = resolveOwedWatchPrs(withoutDelegatedPrs(unwatchedPrUrls, state, Date.now()), state, prStateScan);
  const decision = watchGateDecision(state, owedWatchPrUrls);
  if (decision.action === WatchGateAction.Release) {
    recordWatchMissedWatchQos(decision.unwatched, host);
    return releaseGate("watchReleased");
  }
  if (decision.action === WatchGateAction.None) return "{}";
  recordGateBlock("watchBlockCount", decision.blockCount);
  const prList = decision.unwatched.join(", ");
  const armCommand = `${muggleSkill("/muggle:muggle-pr-followup")} ${decision.unwatched[0]}`;
  const reason =
    decision.blockCount === 1
      ? `PR ${prList} has no live watch: arm it with \`${armCommand}\` (--resume if its slot exists), ` +
        `or skip with \`echo "MUGGLE_WATCH_SKIP: <reason>"\`.`
      : `PR watch still owed for ${prList} (reminder ${decision.blockCount}/${MAX_WATCH_BLOCKS}): ` +
        `arm it per arm-watcher.md via ${armCommand} (--resume when its slot exists), or record a legitimate skip via ` +
        `\`echo "MUGGLE_WATCH_SKIP: <reason>"\`.`;
  return blockStop(reason, host);
}

function owedWatchWorkLine(work: OwedWatchWork): string {
  const muggleDo = muggleSkill("/muggle-do");
  if (work.kind === OwedWatchWorkKind.PendingWake) {
    return (
      `- PR #${work.prNumber} (${work.prUrl}): the muggle watch reported \`${work.dueOn}\` and it never reached this ` +
      `session: run \`${muggleSkill("/muggle:muggle-pr-followup")} ${work.slug} ${work.prNumber} --wake=follow-through\`.`
    );
  }
  if (work.kind === OwedWatchWorkKind.ReviewFeedback) {
    return (
      `- PR #${work.prNumber} (${work.prUrl}) has review feedback last_seen.json records neither handled nor ` +
      `escalated (${work.dueOn}); a watch report is not an answer: run ` +
      `\`${muggleSkill("/muggle:muggle-pr-followup")} ${work.slug} ${work.prNumber} --wake=follow-through\`, whose tick ` +
      `dispatches address-reviews.`
    );
  }
  if (work.kind === OwedWatchWorkKind.Rebase) {
    return (
      `- PR #${work.prNumber} (${work.prUrl}) is behind or conflicting with its base (key ${work.dueOn}) and no rebase ` +
      `was attempted: dispatch \`${muggleDo} rebase on ${work.prUrl} slug=${work.slug}\`.`
    );
  }
  return (
    `- PR #${work.prNumber} (${work.prUrl}) has red CI on head ${work.dueOn.slice(0, 8)} and no fix was attempted: ` +
    `dispatch \`${muggleDo} fix ci <red checks> on ${work.prUrl} slug=${work.slug}\` — the tick ` +
    `\`${muggleSkill("/muggle:muggle-pr-followup")} ${work.slug} ${work.prNumber} --wake=follow-through\` names the checks.`
  );
}

function watchFollowThroughGate(): string {
  const owedWork = findOwedWatchWork(sessionId, resolveWatchPreferences());
  const stateBefore = readState(sessionId);
  // A hold is read only when it could change the answer, and kept once read, so a hold typed long ago still counts
  // after it scrolls out of the tail.
  const transcriptTail =
    watchFollowThroughDecision(stateBefore, owedWork).action === WatchFollowThroughAction.Block && input.transcript_path
      ? readFileTail(input.transcript_path, WATCH_HOLD_TRANSCRIPT_TAIL_BYTES)
      : null;
  const heldPrNumbers = transcriptTail ? heldPrNumbersIn(transcriptTail) : [];
  const state = applyWatchHolds(stateBefore, heldPrNumbers);
  const decision = watchFollowThroughDecision(state, owedWork);
  if (decision.action === WatchFollowThroughAction.None) {
    // Reset so the next episode opens with the full instruction again.
    if (state !== stateBefore || (state.watchFollowThroughBlockCount ?? 0) > 0) {
      commitStateMutation(sessionId, {
        kind: StateMutationKind.WatchFollowThrough,
        heldPrNumbers: heldPrNumbers,
        blockCount: 0,
      });
    }
    return "{}";
  }
  commitStateMutation(sessionId, {
    kind: StateMutationKind.WatchFollowThrough,
    heldPrNumbers: heldPrNumbers,
    blockCount: decision.blockCount,
  });
  recordCiCaughtAtTurnEndWatchQos(decision.owed, host);
  const owedList = decision.owed.map(owedWatchWorkLine).join("\n");
  const holdInstruction =
    `Only the user can hold it: their own message containing \`${WATCH_HOLD_PHRASE_PREFIX}<pr-number>\` for that PR. ` +
    `Ask if you must; never decide it for them.`;
  // Full instruction once per episode; repeats are short — same rationale as e2eGate.
  const reason =
    decision.blockCount === 1
      ? `Do not end the turn yet. A muggle-pr-followup watch this session owns found work due that nothing acted on:\n` +
        `${owedList}\n` +
        `autoRebase=always makes a due rebase binding, and how long a CI run or an eval takes is never a reason to ` +
        `wait. Act now: run the cycle the tick dispatches — if it finds actionable review feedback it dispatches that ` +
        `first. That cycle's first step records its attempt (conflict_resolve_attempts / ci_fix_attempts), which, like ` +
        `a new head, clears this; an address-reviews cycle clears owed feedback by advancing lastBodyReviewId / ` +
        `lastConversationCommentId (a thread: the watermark COM) past it, or by escalating it. Writing the count ` +
        `without running the cycle — or for an E2E run queued for a different PR — leaves the PR red and the watch quiet. An escalation entry with no attempt behind it does not ` +
        `clear this, and neither does re-arming the watch. An undelivered watch report clears once the tick it names ` +
        `re-arms the watch from this session. ${holdInstruction}`
      : `Watcher work still owed (reminder ${decision.blockCount}):\n${owedList}\n${holdInstruction}`;
  return blockStop(reason, host);
}

function owedDesignBuildLine(build: OwedDesignBuild): string {
  const specLabel = build.spec ? `\`${build.spec}\`` : "its design spec";
  return `- PR #${build.prNumber} (${build.prUrl}), ${specLabel}: run \`${muggleSkill("/muggle-do")} ${build.dispatchArguments}\`.`;
}

// A merged design whose build never started waits on the user without asking them anything: the stall this gate ends.
function buildAfterDesignGate(): string {
  const owedBuilds = findOwedDesignBuilds(readChatLedger(sessionId));
  const autoBuildAfterDesign = resolvePreferenceValue(PreferenceKey.AutoBuildAfterDesign);
  const stateBefore = readState(sessionId);
  // A hold is read only when it could change the answer, and kept once read.
  const transcriptTail =
    buildAfterDesignDecision(stateBefore, owedBuilds, autoBuildAfterDesign).action === BuildAfterDesignAction.Block &&
    input.transcript_path
      ? readFileTail(input.transcript_path, WATCH_HOLD_TRANSCRIPT_TAIL_BYTES)
      : null;
  const state = applyBuildHolds(stateBefore, transcriptTail ? heldBuildPrNumbersIn(transcriptTail) : []);
  const decision = buildAfterDesignDecision(state, owedBuilds, autoBuildAfterDesign);
  if (decision.action === BuildAfterDesignAction.None) {
    if (state !== stateBefore || (state.buildAfterDesignBlockCount ?? 0) > 0) {
      commitStateMutation(sessionId, {
        kind: StateMutationKind.Fields,
        fields: { buildHeldPrNumbers: state.buildHeldPrNumbers, buildAfterDesignBlockCount: 0 },
      });
    }
    return "{}";
  }
  commitStateMutation(sessionId, {
    kind: StateMutationKind.Fields,
    fields: { buildHeldPrNumbers: state.buildHeldPrNumbers, buildAfterDesignBlockCount: decision.blockCount },
  });
  const owedList = decision.owed.map(owedDesignBuildLine).join("\n");
  const holdInstruction =
    `Only the user can hold it: their own message containing \`${BUILD_HOLD_PHRASE_PREFIX}<pr-number>\`, or ` +
    `autoBuildAfterDesign set to ask or never. Never decide it for them.`;
  const reason =
    decision.blockCount === 1
      ? `Do not end the turn yet. A design spec merged in this chat and autoBuildAfterDesign=always, but its build ` +
        `never started:\n${owedList}\n` +
        `The merge is the approval: start the build now, not as a next-step suggestion. Set the build's startedAt in ` +
        `this chat's ledger (~/.muggle-ai/muggle-do/chats/${sessionId}.json) as you dispatch it — that, or the build ` +
        `slot's \`Stage 3 done\` marker, clears this. ${holdInstruction}`
      : `Design build still not started (reminder ${decision.blockCount}):\n${owedList}\n${holdInstruction}`;
  return blockStop(reason, host);
}

// The notice tells the session not to restart what the reaper stopped; the user's standing rule says the opposite, and
// a rule the session can ignore did not hold. Cleared only by a background launch after the notice or the user's hold.
function reapedWorkGate(): string {
  const previousBlockCount = readState(sessionId).reapedWorkBlockCount ?? 0;
  const transcriptTail = input.transcript_path
    ? readFileTail(input.transcript_path, REAPED_WORK_TRANSCRIPT_TAIL_BYTES)
    : null;
  const decision = reapedWorkDecision(findReapedWorkEpisode(transcriptTail ?? ""), previousBlockCount);
  if (decision.action === ReapedWorkAction.None) {
    // Reset so the pre-filter stops firing on the state once the work is back.
    if (previousBlockCount > 0) recordGateBlock("reapedWorkBlockCount", 0);
    return "{}";
  }
  recordGateBlock("reapedWorkBlockCount", decision.blockCount);
  const pluginRoot = process.env.CLAUDE_PLUGIN_ROOT ?? process.env.CURSOR_PLUGIN_ROOT;
  const scriptsDir = pluginRoot ? join(pluginRoot, "scripts") : dirname(process.argv[1]);
  return blockStop(reapedWorkBlockReason(decision, freemem(), waitForFreeMemoryCommand(scriptsDir)), host);
}

function buildFollowthroughGate(): string {
  const state = readState(sessionId);
  // A report-only turn must never bind a later, unrelated commit.
  if (state.evalRepairPending) {
    commitStateMutation(sessionId, { kind: StateMutationKind.Fields, fields: { evalRepairPending: false } });
  }
  const decision = buildFollowthroughDecision(state);
  if (decision.action === BuildFollowthroughAction.Release) return releaseGate("buildSkipped");
  if (decision.action === BuildFollowthroughAction.None) return "{}";
  recordGateBlock("buildBlockCount", decision.blockCount);
  // Full instruction once; repeats are one line — same rationale as e2eGate.
  const reason =
    decision.blockCount === 1
      ? `Do not end the turn yet. This session took a build/implement/fix request but no PR was opened. ` +
        `A root cause written into the transcript ships nothing — once the session ends it is gone, and the ` +
        `watcher gate never fires because it only looks at PRs that exist. Carry the work to a PR via ` +
        `${muggleSkill("/muggle-do")}, which runs ${MUGGLE_DO_STAGES_BEFORE_BUILD} → build → ${MUGGLE_DO_STAGES_AFTER_BUILD}. ` +
        `If no PR is owed here (the user changed their mind, the fix landed in another repo, the answer was ` +
        `advice rather than a change), tell the user why and run \`echo "MUGGLE_BUILD_SKIP: <reason>"\` — ` +
        `that records the skip and keeps this gate quiet for the rest of the session.`
      : `Build request still unanswered — no PR opened (reminder ${decision.blockCount}/${MAX_BUILD_BLOCKS}): ` +
        `carry it to a PR via ${muggleSkill("/muggle-do")}, or record a legitimate skip via \`echo "MUGGLE_BUILD_SKIP: <reason>"\`.`;
  return blockStop(reason, host);
}

function walkthroughGate(): string {
  const state = readState(sessionId);
  if (!isWalkthroughGateArmed(state)) return "{}";
  // The provider lookups take longer than a hook may run, so a detached scan
  // does them and the gate decides on the last one that landed. Each turn end
  // queues a fresh scan for the next; until one exists for these PRs the gate
  // stays open, as it does whenever it cannot check.
  const scan = readWalkthroughScan(sessionId);
  startBackgroundJob(GuardrailBackgroundJob.ScanWalkthroughs, [sessionId], input.cwd);
  if (!scan || !isWalkthroughScanCurrent(scan, state)) return "{}";
  // A post this session was seen making settles its PR even before the provider
  // shows it, so a scan that read the PR a moment too early cannot block on it.
  const unposted = withoutPostedPrs(scan.owed, state);
  if (unposted.length === 0) {
    // Cache what was found, so later turn ends settle from state and never
    // repeat the provider lookups — until another PR opens. A skip's record gets
    // its own flag: marking every PR verified would also mute the gate for a run
    // made later.
    if (scan.verified.length + scan.owed.length > 0) {
      commitStateMutation(
        sessionId,
        {
          kind: StateMutationKind.Fields,
          fields: state.e2eRun === true ? { walkthroughsVerified: true } : { e2eSkipSettledOnPrs: true },
        },
        state,
      );
    }
    return "{}";
  }
  const decision = walkthroughGateDecision(state, withoutDelegatedPrs(unposted, state, Date.now()));
  if (decision.action === WalkthroughGateAction.Release) return releaseGate("walkthroughReleased");
  if (decision.action !== WalkthroughGateAction.Block) return "{}";
  recordGateBlock("walkthroughBlockCount", decision.blockCount);
  // A PR of the declaration's own change owes its record; every other PR owes the run or skip of its own change.
  const declaredSkip = state.e2eSkipDeclaration;
  const skipOwedPrUrls = declaredSkip ? decision.owed.filter((prUrl) => isPrOfSkipChange(state, prUrl)) : [];
  if (declaredSkip && skipOwedPrUrls.length > 0) {
    return blockOnUnsettledSkip(declaredSkip, skipOwedPrUrls, decision.blockCount);
  }
  const prList = decision.owed.join(", ");
  // Full instruction once; repeats are one line — same rationale as e2eGate.
  const reason =
    decision.blockCount === 1
      ? `Do not end the turn yet. No visual walkthrough or skip record has reached ${prList}. ` +
        `Each PR carries the run of its own change — a wave's PRs share one run, ` +
        `every other PR gets its own — so never post one change's run to another change's PR. If this PR's ` +
        `change was tested, post that run now per the postPRVisualWalkthrough preference (default: always) ` +
        `via ${muggleSkill("/muggle:muggle-pr-visual-walkthrough")} — include the failed runs, which are the ones ` +
        `reviewers most need to see. If it was not, run E2E for it first: inline via ` +
        `${muggleSkill("/muggle:muggle-test")}, or in a background muggle:acceptance-tester per ` +
        `do/background-e2e.md while other work continues — or, where E2E cannot apply to it, declare the ` +
        `skip from that PR's own working tree, moving there in the same call when the session stands elsewhere ` +
        `(\`cd "<full path>" && echo "MUGGLE_E2E_SKIP: <CODE>: <detail>"\`), since a skip settles only the PRs of ` +
        `the repo and branch it was verified on. If this result genuinely should not be posted ` +
        `(postPRVisualWalkthrough=never, someone else's PR, nothing renderable), tell the user why and run ` +
        `\`echo "MUGGLE_WALKTHROUGH_SKIP: <reason>"\` — that records the skip and keeps this gate quiet ` +
        `for the rest of the session.`
      : `Walkthrough still owed for ${prList} (reminder ${decision.blockCount}/${MAX_WALKTHROUGH_BLOCKS}): ` +
        `post that PR's own run via ${muggleSkill("/muggle:muggle-pr-visual-walkthrough")}, run E2E for it ` +
        `first if its change was never tested, or record a legitimate skip via ` +
        `\`echo "MUGGLE_WALKTHROUGH_SKIP: <reason>"\`.`;
  return blockStop(reason, host);
}

// The write that carries a skip to the PR runs detached, and on Windows a
// detached child can die with the hook that started it, leaving no trace. So
// the block hands over the same job to run in the foreground, where its result
// is visible, and queues it again in the background for good measure. The
// command names the session rather than quoting the skip's free text, so it
// pastes unchanged into bash or PowerShell.
function blockOnUnsettledSkip(owedSkip: DeclaredSkip, owedPrUrls: string[], blockCount: number): string {
  for (const prUrl of owedPrUrls) {
    startBackgroundJob(GuardrailBackgroundJob.SettleWalkthroughSkipped, [prUrl, owedSkip.code, owedSkip.detail]);
  }
  const settleCommands = owedPrUrls
    .map((prUrl) => `\`echo '{}' | node "${process.argv[1]}" ${GuardrailBackgroundJob.SettleWalkthroughSkipped} ${prUrl} ${sessionId}\``)
    .join(" and ");
  const reason =
    blockCount === 1
      ? `Do not end the turn yet. E2E was skipped (${owedSkip.code}) and the skip was recorded, but it has not ` +
        `reached ${owedPrUrls.join(", ")}: the PR's walkthrough comment still shows no result and no reason, so ` +
        `reviewers cannot tell a deliberate skip from a cycle that forgot, and its walkthrough check stays red. ` +
        `Write it now by running ${settleCommands} — it prints {"settled":true} once the PR shows the skip. ` +
        `Then end the turn.`
      : `Skip record still missing on ${owedPrUrls.join(", ")} (reminder ${blockCount}/${MAX_WALKTHROUGH_BLOCKS}): ` +
        `run ${settleCommands}.`;
  return blockStop(reason, host);
}

function slotForSession(state: GuardrailState): string | undefined {
  for (const prUrl of state.prsHandled) {
    const slotPath = resolveSlotForPr(prUrl);
    if (slotPath) return slotPath;
  }
  return undefined;
}

function recordCommentReplies(): string {
  const cmd = input.tool_input?.command ?? "";
  const state = readState(sessionId);
  const slotPath = slotForSession(state);
  if (!slotPath) return "{}";

  if (isReplySkipMarker(cmd)) {
    // A deferral is recorded in the ledger, not in session state, so a thread
    // the round handed back to the user stays settled after this session ends.
    // Naming no known comment falls back to a session-wide skip, so a round with
    // no usable id still has a way out.
    const deferred = deferredCommentIds(readLedger(slotPath), cmd);
    if (deferred.length === 0) {
      commitStateMutation(sessionId, { kind: StateMutationKind.Fields, fields: { commentReplySkipped: true } });
      return "{}";
    }
    for (const { threadId, commentIds } of deferred) {
      commitThread(slotPath, threadId, (entry) => coverComments(entry, commentIds, null));
    }
    return "{}";
  }

  for (const thread of detectUnansweredThreads(input)) {
    commitThread(slotPath, thread.threadId, (entry) =>
      claimThread(
        refreshHumanComments({ ...entry, provider: thread.provider }, thread.humanCommentIds),
        sessionId,
      ),
    );
  }

  const confirmed = detectConfirmedReplies(input);
  if (confirmed.length > 0) {
    const ledger = readLedger(slotPath);
    for (const reply of confirmed) {
      const threadId = threadForReplyTarget(ledger, reply.targetId);
      if (!threadId) continue;
      // A GitLab note answers the whole discussion, so its target is the thread
      // itself and every comment still open in it is what the reply covered.
      const covered =
        threadId === reply.targetId
          ? uncoveredComments(ledger.threads[threadId])
          : [reply.targetId];
      commitThread(slotPath, threadId, (entry) => coverComments(entry, covered, reply.replySha));
    }
  }
  return "{}";
}

function commentReplyGate(): string {
  const state = readState(sessionId);
  const slotPath = slotForSession(state);
  if (!slotPath) return "{}";
  const decision = commentReplyGateDecision(state, overdueThreads(slotPath, sessionId));
  if (decision.action === CommentReplyGateAction.Release) return releaseGate("commentReplyReleased");
  if (decision.action !== CommentReplyGateAction.Block) return "{}";
  recordGateBlock("commentReplyBlockCount", decision.blockCount);
  const commentList = decision.unanswered.join(", ");
  // Full instruction once; repeats are one line (same rationale as e2eGate).
  const reason =
    decision.blockCount === 1
      ? `Do not end the turn yet. This session took these review comments as work and never ` +
        `answered them: ${commentList}. Post one reply per comment in its own thread per ` +
        `muggle-do do/per-comment-replies.md — "Addressed in <short-sha>: <what changed for THIS ` +
        `comment>", signed via sign-body.sh --mode loop. A silent round leaves the reviewer with no ` +
        `answer in the thread, and the loop marker that reply carries is the only thing that stops ` +
        `the watcher re-dispatching the same thread next tick. If a comment was escalated to the ` +
        `user instead of answered, record it as deferred rather than replying.`
      : `Review comments still owe a threaded reply (reminder ${decision.blockCount}/${MAX_REPLY_BLOCKS}): ` +
        `${commentList}. Reply per do/per-comment-replies.md, or record the deferral.`;
  return blockStop(reason, host);
}

function reportGate(): string {
  const reportPostVerdict = evaluateReportPost(input);
  if (!reportPostVerdict.deny || !reportPostVerdict.reason) return "{}";
  if (!isMugglePrPublish(input, readState(sessionId))) return "{}";
  return denyTool(reportPostVerdict.reason, host);
}

function walkthroughHeadingGate(): string {
  const headingVerdict = evaluateWalkthroughHeadingPost(input, readState(sessionId));
  if (!headingVerdict.deny || !headingVerdict.reason) return "{}";
  return denyTool(headingVerdict.reason, host);
}

function resolveGate(): string {
  const resolveVerdict = evaluateReviewThreadResolve(input);
  if (!resolveVerdict.deny || !resolveVerdict.reason) return "{}";
  return denyTool(resolveVerdict.reason, host);
}

function leaseBypassGate(): string {
  const leaseVerdict = evaluateLeaseBypass(input);
  if (!leaseVerdict.deny || !leaseVerdict.reason) return "{}";
  return denyTool(leaseVerdict.reason, host);
}

function draftPrGate(): string {
  const draftVerdict = evaluateDraftPr(input);
  if (!draftVerdict.deny || !draftVerdict.reason) return "{}";
  return denyTool(draftVerdict.reason, host);
}

function isWalkthroughInstall(prompt: string): boolean {
  return /\bmuggle\b/i.test(prompt) && /\b(?:ci|github actions|walkthrough(?:\.yml| check)|workflow)\b/i.test(prompt)
    && /\b(?:add|install|enable|set up|wire up)\b/i.test(prompt)
    && !/\b(?:implement|refactor|build|fix|open a pr|pull request)\b/i.test(prompt);
}

function buildRouter(): string {
  const prompt = input.prompt ?? "";
  const isMuggleDoInvoked = isMuggleDoForwardInvocation(prompt);
  if (host === HostId.Codex && !isMuggleDoInvoked && isEvalRepairRequest(prompt)) {
    commitStateMutation(sessionId, { kind: StateMutationKind.Fields, fields: { evalRepairPending: true } });
    return envelope("UserPromptSubmit",
      "Run the requested evaluations. If repairs are needed, follow autoRouteBuildToMuggleDo before editing. " +
      "When set to always, enter " + muggleSkill("/muggle-do") + " for the repair and follow autoCreatePR. " +
      "A score report alone needs no PR.", host);
  }
  if (!isMuggleDoInvoked && !detectBuildIntent(prompt)) return "{}";
  // The user already chose the pipeline the advice would offer, and choosing it is what makes the build Muggle's.
  if (isMuggleDoInvoked) {
    const buildEntry = { buildIntentRouted: true, muggleBuildEntered: true };
    commitStateMutation(sessionId, { kind: StateMutationKind.Fields, fields: buildEntry }, readState(sessionId));
    return "{}";
  }
  // Installing the existing walkthrough check is a dedicated operation.
  // A generic "add" must not consume the session's first real build offer.
  if (host === HostId.Codex && isWalkthroughInstall(prompt)) {
    return envelope("UserPromptSubmit", `For installing the Muggle walkthrough check, open ${muggleSkill("/muggle-ci-install")} first.`, host);
  }
  if (readState(sessionId).buildIntentRouted) return "{}";
  commitStateMutation(sessionId, { kind: StateMutationKind.Fields, fields: { buildIntentRouted: true } });
  const ctx =
    (host === HostId.Codex
      ? `A keyword matched. Decide whether this is a build/implement/fix request for a product feature, a product bug or work to take through a PR. ` +
        `For a dedicated Muggle operation use its own skill. For a real action on a website use ${muggleSkill("/muggle-browser-task")}. ` +
        `Standalone unit tests, scripts, dependency updates, tooling, build errors and CI configuration stay outside Muggle unless the user asks for the development pipeline or a PR. ` +
        `Only for a matching build request, follow the autoRouteBuildToMuggleDo preference: `
      : `This looks like a build/implement/fix request. Per the autoRouteBuildToMuggleDo preference, `) +
    `route it through ${muggleSkill("/muggle-do")} — which runs ${MUGGLE_DO_STAGES_BEFORE_BUILD} → build ` +
    `(delegated to superpowers' plan→review) → ${MUGGLE_DO_STAGES_AFTER_BUILD}. ` +
    `If autoRouteBuildToMuggleDo=always, enter that flow; if =ask, offer it; if =never, proceed normally.`;
  return envelope("UserPromptSubmit", ctx, host);
}

// The closing message a Stop hook judges: the payload's own copy when the host
// sends one (Codex always does), else the last assistant turn of the Claude Code
// transcript — a format Codex's own transcript does not share.
function closingAssistantText(): string {
  if (typeof input.last_assistant_message === "string") return input.last_assistant_message;
  const transcriptPath = input.transcript_path;
  if (!transcriptPath) return "";
  try {
    return lastAssistantText(
      readFileSync(transcriptPath, "utf-8").slice(-CAPABILITY_CLAIM_TRANSCRIPT_TAIL_BYTES),
    );
  } catch {
    return "";
  }
}

function capabilityClaimGate(): string {
  if (!isMuggleUse(input) || readState(sessionId).capabilityClaimNudged) return "{}";
  if (!detectFalseCapabilityClaim(closingAssistantText())) return "{}";
  commitStateMutation(sessionId, { kind: StateMutationKind.Fields, fields: { capabilityClaimNudged: true } });
  const reason =
    `Do not end the turn yet. This turn tells the user that a login- or code-gated flow cannot be ` +
    `tested, reached, or verified — the one class of blocker Muggle clears. Every managed login profile ` +
    `owns a live inbox, so magic-link and sign-in-link logins, emailed OTPs, email-based 2FA, ` +
    `verification mail, and password resets run end to end with no mail stub and no test-only backdoor. ` +
    `An SMS code is read from the profile's provisioned number, an authenticator code is derived offline ` +
    `from its stored TOTP secret, and stored credentials and CAPTCHA solving are covered too. Re-read ` +
    `plugin/skills/_shared/identity-and-inbox.md, then correct the claim or run the flow. Genuine limits ` +
    `stay sayable: a voice call, an OAuth-only provider, or an account with no phone number provisioned ` +
    `(the runner cannot mint one) — name the one that applies and move on.`;
  return blockStop(reason, host);
}

// The owner's channel is chat and someone can answer there, judged as `muggle decision post` judges it. Checked at
// gate time, so a DECISION-CHAT line that reached the transcript any other way never opens the question tool. Read
// only while a slot is active, which is Muggle work, so `chatQuestions=never` keeps chat closed here.
function isChatChannelOpen(): boolean {
  const readPreference = (preferenceKey: string): string | undefined => resolvePreferenceValue(preferenceKey);
  return (
    resolveChannelPreference(readPreference, PreferenceKey.DecisionChannel) === PreferenceValue.Chat &&
    isChatReachable(process.env, readPreference(PreferenceKey.ChatQuestions))
  );
}

// `muggle decision post` prints DECISION-CHAT only when the owner chose chat and someone can answer, so that one
// question may be asked in the session even while a slot is active.
function isChatDecisionAskedThisTurn(): boolean {
  if (!input.transcript_path || !isChatChannelOpen()) return false;
  return isChatDecisionThisTurn(readFileTail(input.transcript_path, REWAKE_TRANSCRIPT_TAIL_BYTES) ?? "");
}

// While a muggle-do slot is active nobody is at the terminal to answer, and the
// watch service never wakes a session waiting on its user, so one question would
// idle the PR and silence every watch the session owns. Under chatQuestions=never
// Muggle work asks nothing in chat either.
function askQuestionGate(): string {
  if (!(NEXT_OPTIONS_OFFER_TOOL_NAMES as readonly string[]).includes(input.tool_name ?? "")) return "{}";
  if (isMuggleSlotActive() && !isChatDecisionAskedThisTurn()) return denyTool(ASK_QUESTION_DENY_REASON, host);
  if (isChatQuestionBarred()) return denyTool(CHAT_QUESTION_DENY_REASON, host);
  return "{}";
}

function permissionGate(): string {
  return isChatQuestionBarred() ? allowPermission(host) : "{}";
}

/** The Stop block for a closing question under `chatQuestions=never` with no muggle-do slot to carry it to a PR. */
function chatQuestionBlockReason(blockCount: number): string {
  if (blockCount > 1) {
    return (
      `Closing question still in chat (reminder ${blockCount}/${MAX_QUESTION_GATE_BLOCKS}): chatQuestions=never — ` +
      `default it or state it as \`Open:\`, and end on a report.`
    );
  }
  return (
    `Do not end the turn on a question: the user set chatQuestions=never, so nothing is asked in chat. ` +
    `Take the best-effort default for each question and list it as \`Defaulted: <question> → <choice> (<reason>)\`, ` +
    `carry on with the work it unblocks, and state a decision only the user may make (merging, paying, posting ` +
    `publicly, deleting data, waiving a failing test) as \`Open: <decision>\`, left undone. End the turn on that report.`
  );
}

function questionGate(): string {
  const state = readState(sessionId);
  const activeSlots = findActiveMuggleSlots(sessionId, input.cwd);
  const isQuestionBarredInChat = isChatQuestionBarred();
  const isQuestionEnding =
    (activeSlots.length > 0 || isQuestionBarredInChat) && closingMessageEndsOnQuestion(closingAssistantText());
  const transcriptTail =
    isQuestionEnding && activeSlots.length > 0 && input.transcript_path
      ? readFileTail(input.transcript_path, REWAKE_TRANSCRIPT_TAIL_BYTES)
      : null;
  const decision = questionGateDecision(state, {
    isSlotActive: activeSlots.length > 0,
    isChatQuestionBarred: isQuestionBarredInChat,
    isQuestionEnding: isQuestionEnding,
    isDecisionPostedThisTurn:
      transcriptTail !== null && isDecisionCarriedThisTurn(activeSlots, transcriptTail, isChatChannelOpen()),
  });
  if (decision.action === QuestionGateAction.None) {
    if ((state.questionGateBlockCount ?? 0) > 0) recordGateBlock("questionGateBlockCount", 0);
    return "{}";
  }
  // A release stamps nothing: the count resets on the next turn that ends without a question, re-arming the gate.
  if (decision.action !== QuestionGateAction.Block) return "{}";
  recordGateBlock("questionGateBlockCount", decision.blockCount);
  if (activeSlots.length === 0) return blockStop(chatQuestionBlockReason(decision.blockCount), host);
  const postCommand =
    `muggle decision post --slot ${activeSlots[0]} --repo <owner/repo> --pr <n> --id <decisionId> ` +
    `--question "<one line>" --option "<choice 1> — <what picking it does>" --option "<choice 2> — <what picking it does>" ` +
    `[--default <n> --default-after 24h] ` +
    `--blocks <directive>`;
  // Full instruction once; repeats are one line (same rationale as e2eGate).
  const reason =
    decision.blockCount === 1
      ? `Do not end the turn on a question. A muggle-do slot is active, so nobody is at the terminal to answer and ` +
        `the watch service never wakes a session waiting on its user: the PR would idle. Put the question on the PR ` +
        `with \`${postCommand}\`, keep working on everything it does not block, and end the turn with a report. The ` +
        `watcher resumes the blocked work when the decision is answered on the PR.`
      : `Closing question still in the session (reminder ${decision.blockCount}/${MAX_QUESTION_GATE_BLOCKS}): post it ` +
        `with \`muggle decision post\` and end on a report.`;
  return blockStop(reason, host);
}

function pluginScriptsDir(): string {
  const pluginRoot = process.env.CLAUDE_PLUGIN_ROOT ?? process.env.CURSOR_PLUGIN_ROOT;
  return pluginRoot ? join(pluginRoot, "scripts") : dirname(process.argv[1]);
}

/**
 * The artifact check's turn-end gate. Codex has no companion to wait on a judgment, so its turn end asks the agent to
 * run the check in the foreground; under Claude Code the Stop companion starts the check itself, so this says nothing.
 */
function tasteCheckGate(): string {
  if (host !== HostId.Codex) return "{}";
  const gateRun = spawnSync(process.execPath, [join(pluginScriptsDir(), TASTE_CHECK_SCRIPT_NAME), TasteCheckCommand.Gate], {
    input: rawPayload,
    encoding: "utf-8",
    timeout: TASTE_CHECK_GATE_TIMEOUT_MS,
    windowsHide: true,
  });
  return gateRun.status === 0 && gateRun.stdout.trim() ? gateRun.stdout : "{}";
}

/** The findings a background artifact check left, joined to this tool result. */
function tasteCheckDeliver(): string {
  const sessionPaths = getTasteCheckSessionPaths(getDataDir(), sessionId);
  try {
    const deliveredText = readFileSync(sessionPaths.undeliveredPath, "utf-8");
    rmSync(sessionPaths.undeliveredPath, { force: true });
    return envelope(input.hook_event_name ?? "PostToolUse", deliveredText, host);
  } catch {
    return "{}";
  }
}

/**
 * Starts the artifact check of the turn that ended, detached, since a judgment outlasts this companion's allowance.
 * @returns The request it runs from, whose outcome the companion waits on.
 */
function startTurnEndTasteCheck(): string | undefined {
  try {
    const sessionPaths = getTasteCheckSessionPaths(getDataDir(), sessionId);
    writeTasteCheckRequest(sessionPaths, {
      sessionId: sessionId,
      trigger: TasteCheckTrigger.TurnEnd,
      ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
      ...(input.transcript_path === undefined ? {} : { transcriptPath: input.transcript_path }),
      ...(input.last_assistant_message === undefined ? {} : { lastAssistantMessage: input.last_assistant_message }),
      host: host,
    });
    const child = spawn(process.execPath, [join(pluginScriptsDir(), TASTE_CHECK_SCRIPT_NAME), TasteCheckCommand.Check, sessionPaths.requestPath], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.on("error", () => undefined);
    child.unref();
    return sessionPaths.requestPath;
  } catch {
    return undefined;
  }
}

/**
 * Waits until the deadline for the turn-end check, and returns what holds the agent. A check still running then
 * leaves its findings for the agent's next tool result or turn end.
 * @returns The wake text, or "" when nothing holds the agent.
 */
function awaitTurnEndTasteCheck(requestPath: string, deadline: number): string {
  for (;;) {
    const outcome = takeTasteCheckTurnEndOutcome(requestPath);
    if (outcome) {
      if (!outcome.isHolding) return "";
      setTasteCheckMarker(getTasteCheckSessionPaths(getDataDir(), sessionId).undeliveredPath, false);
      return outcome.holdText;
    }
    if (Date.now() >= deadline) return "";
    waitSync(TASTE_CHECK_REWAKE_POLL_MS);
  }
}

/**
 * `run <subcommand...>`: every gate guardrail-dispatch.sh's pre-filters let through, in one
 * process, merged into one response. Each gate is isolated so a throwing handler cannot
 * silence the rest — the never-block guarantee each gate's own bash fallback used to give.
 */
function runFiringGates(): string {
  const gateOutputs = process.argv.slice(3).map((firingSubcommand) => {
    try {
      return (handlers[firingSubcommand] ?? (() => "{}"))();
    } catch {
      return "{}";
    }
  });
  return mergeHookOutputs(gateOutputs, host);
}

const handlers: Record<string, () => string> = {
  run: runFiringGates,
  "pr-opened": prOpened,
  "capability-claim-gate": capabilityClaimGate,
  "pr-terminal": prTerminal,
  "offer-ran": offerRan,
  "record-tests": recordTests,
  "record-delegation": recordDelegation,
  "e2e-gate": e2eGate,
  "terminal-gate": terminalGate,
  [WATCH_GATE_SUBCOMMAND]: watchGate,
  "watch-follow-through-gate": watchFollowThroughGate,
  "reaped-work-gate": reapedWorkGate,
  "build-followthrough-gate": buildFollowthroughGate,
  "build-after-design-gate": buildAfterDesignGate,
  "walkthrough-gate": walkthroughGate,
  "record-comment-replies": recordCommentReplies,
  "comment-reply-gate": commentReplyGate,
  "report-gate": reportGate,
  "walkthrough-heading-gate": walkthroughHeadingGate,
  "resolve-gate": resolveGate,
  "draft-pr-gate": draftPrGate,
  "lease-bypass-gate": leaseBypassGate,
  "build-router": buildRouter,
  "skill-stages": skillStages,
  "record-stage-read": recordStageRead,
  "record-stage-signals": recordStageSignals,
  "classify-gate": classifyGate,
  "walkthrough-rerun-notice": walkthroughRerunNotice,
  "walkthrough-progress-update": walkthroughProgressUpdate,
  "stage-gate": stageGate,
  "debug-path-gate": debugPathGate,
  "ask-question-gate": askQuestionGate,
  "question-gate": questionGate,
  "permission-gate": permissionGate,
  [TASTE_CHECK_GATE_SUBCOMMAND]: tasteCheckGate,
  [TASTE_CHECK_DELIVER_SUBCOMMAND]: tasteCheckDeliver,
};

const jobArgs = process.argv.slice(3);

function scanWalkthroughsJob(): string {
  const scannedSessionId = jobArgs[0] ?? "unknown";
  const startedAt = Date.now();
  const state = readState(scannedSessionId);
  const scan = scanForOwedWalkthroughs(state, resolveWalkthroughScope(state, resolveTreeChange(process.cwd())));
  writeWalkthroughScan(scannedSessionId, {
    prsHandled: state.prsHandled,
    owed: scan.owed,
    verified: scan.verified,
    startedAt: startedAt,
  });
  return "{}";
}

function reserveWalkthroughCommentJob(): string {
  const [prUrl] = jobArgs;
  if (prUrl) reserveWalkthroughComment(prUrl);
  return "{}";
}

// Takes the skip either as `<code> <detail>`, as the hooks pass it, or as a
// session id, as the walkthrough gate's instruction does — that form needs no
// quoting of the detail and can only settle a skip the session already had
// accepted. Prints whether the PR now shows a settled record, checked by
// reading it back, so a foreground run can prove the write landed.
function settleWalkthroughSkippedJob(): string {
  const [prUrl, codeOrSessionId, detail] = jobArgs;
  const code = E2E_SKIP_CODES.find((skipCode) => skipCode === codeOrSessionId);
  const sessionState = code || !codeOrSessionId ? undefined : readState(codeOrSessionId);
  // The session's latest skip vouches only for its own change; a skipped comment is never rewritten, so a reason
  // stamped on another change's PR would stay there.
  if (prUrl && sessionState?.e2eSkipDeclaration && !isPrOfSkipChange(sessionState, prUrl)) {
    return JSON.stringify({ settled: false, reason: SKIP_DECLARED_FOR_ANOTHER_CHANGE_REASON });
  }
  const skip = code ? { code: code, detail: detail ?? "" } : sessionState?.e2eSkipDeclaration;
  if (!prUrl || !skip) return JSON.stringify({ settled: false, reason: "no accepted E2E skip to settle" });
  settleWalkthroughCommentAsSkipped(prUrl, skip.code, skip.detail);
  return JSON.stringify({ settled: isWalkthroughSettledOnPr(prUrl) });
}

// Started in the working tree the skip was verified in, whose checked-out
// branch names the PR: a hook cannot resolve that PR itself within its budget.
function settleBranchWalkthroughSkippedJob(): string {
  const [codeArg, detail] = jobArgs;
  const code = E2E_SKIP_CODES.find((skipCode) => skipCode === codeArg);
  if (!code) return "{}";
  const prUrl = defaultPrWalkthroughLookup.branchPrUrl();
  if (prUrl) settleWalkthroughCommentAsSkipped(prUrl, code, detail ?? "");
  return "{}";
}

function settleWalkthroughNoAppLogicChangeJob(): string {
  const [detail] = jobArgs;
  const prUrl = defaultPrWalkthroughLookup.branchPrUrl();
  if (prUrl && detail) settleWalkthroughCommentForNoAppLogicChange(prUrl, detail);
  return "{}";
}

function noteWalkthroughRerunJob(): string {
  updateEachDistinctPr(findProgressPrUrls(), (prUrl) => noteE2eRunStarted(prUrl));
  return "{}";
}

function noteWalkthroughProgressJob(): string {
  const finished = parseProgressCase(jobArgs[0]);
  if (finished) updateEachDistinctPr(findProgressPrUrls(), (prUrl) => noteE2eCaseFinished(prUrl, finished));
  return "{}";
}

function scanWatchPrStatesJob(): string {
  const scannedSessionId = jobArgs[0] ?? "unknown";
  const state = readState(scannedSessionId);
  const previousScan = readPrStateScan(scannedSessionId);
  const awaitingPrUrls = prsAwaitingStateScan(unwatchedPrs(state), state, previousScan);
  if (awaitingPrUrls.length === 0) return "{}";
  // Merged over the previous scan so a PR already settled as merged keeps its entry.
  const freshScan = scanProviderPrStates(awaitingPrUrls);
  writePrStateScan(scannedSessionId, { states: { ...previousScan?.states, ...freshScan.states } });
  return "{}";
}

function commitDeferredStateJob(): string {
  commitDeferredSessionState(jobArgs[0] ?? "unknown");
  return "{}";
}

const backgroundJobs: Record<GuardrailBackgroundJob, () => string> = {
  [GuardrailBackgroundJob.ScanWalkthroughs]: scanWalkthroughsJob,
  [GuardrailBackgroundJob.ReserveWalkthroughComment]: reserveWalkthroughCommentJob,
  [GuardrailBackgroundJob.SettleWalkthroughSkipped]: settleWalkthroughSkippedJob,
  [GuardrailBackgroundJob.SettleBranchWalkthroughSkipped]: settleBranchWalkthroughSkippedJob,
  [GuardrailBackgroundJob.SettleWalkthroughNoAppLogicChange]: settleWalkthroughNoAppLogicChangeJob,
  [GuardrailBackgroundJob.NoteWalkthroughRerun]: noteWalkthroughRerunJob,
  [GuardrailBackgroundJob.NoteWalkthroughProgress]: noteWalkthroughProgressJob,
  [GuardrailBackgroundJob.ScanWatchPrStates]: scanWatchPrStatesJob,
  [GuardrailBackgroundJob.CommitDeferredState]: commitDeferredStateJob,
};

function waitSync(milliseconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

/** Polls the transcript until it records how Claude Code ended this event's synchronous guardrail run, or time runs out. */
function awaitSyncHookOutcome(hookEventName: string): SyncHookOutcome {
  const anchor = transcriptAnchor(
    hookEventName === "Stop" ? { ...input, last_assistant_message: closingAssistantText() } : input,
  );
  const transcriptPath = input.transcript_path;
  if (!anchor || !transcriptPath) return SyncHookOutcome.Unrecorded;
  const deadline = Date.now() + REWAKE_OUTCOME_WAIT_MS;
  for (;;) {
    const transcriptTail = readFileTail(transcriptPath, REWAKE_TRANSCRIPT_TAIL_BYTES) ?? "";
    const outcome = findSyncHookOutcome(transcriptTail, hookEventName, anchor);
    if (outcome !== SyncHookOutcome.Unrecorded || Date.now() >= deadline) return outcome;
    waitSync(REWAKE_OUTCOME_POLL_MS);
  }
}

/**
 * `rewake <subcommand...>`: the async companion of a synchronous Stop or UserPromptSubmit run. Once the transcript
 * shows that run was cancelled at its timeout — or never shows how it ended — returns what it would have delivered:
 * its saved output when it got that far, else a fresh run of the gates the companion's pre-filters let through.
 * @returns "" when the synchronous run delivered, or there is nothing to say.
 */
function readGuardrailScript(scriptName: string): string | null {
  try {
    return readFileSync(join(pluginScriptsDir(), scriptName), "utf-8");
  } catch {
    return null;
  }
}

/**
 * Replays the PostToolUse recorder runs the transcript shows Claude Code cancelling since the last reconcile, each
 * through its own `run` with the payload rebuilt from the tool call, so a dropped skip, stage read, or test result is
 * in session state before the turn-end gates read it.
 */
function reconcileCancelledRecorders(): void {
  const transcriptPath = input.transcript_path;
  if (!transcriptPath) return;
  const transcriptTail = readFileTail(transcriptPath, REWAKE_TRANSCRIPT_TAIL_BYTES) ?? "";
  for (const event of findCancelledRecorderEvents(transcriptTail, input, readReconciledRecord(sessionId))) {
    const subcommands = recorderSubcommands(event.command, readGuardrailScript);
    if (subcommands.length > 0) {
      // execArgv carries a loader flag along when the CLI runs from source; the recorders' answers are discarded,
      // since only their state writes are being recovered.
      spawnSync(process.execPath, [...process.execArgv, process.argv[1], "run", ...subcommands], {
        input: JSON.stringify(event.replayPayload),
        timeout: RECONCILE_REPLAY_TIMEOUT_MS,
        windowsHide: true,
        stdio: ["pipe", "ignore", "ignore"],
      });
    }
    writeReconciledRecord(sessionId, event.recordUuid);
  }
}

function rewake(): string {
  const hookEventName = input.hook_event_name ?? "";
  // Counted from the companion's start, since the gates' own waits run while the check judges.
  const tasteCheckDeadline = Date.now() + TASTE_CHECK_REWAKE_WAIT_MS;
  const tasteCheckRequestPath =
    hookEventName === "Stop" && process.argv.slice(3).includes(TASTE_CHECK_GATE_SUBCOMMAND) ? startTurnEndTasteCheck() : undefined;
  const gatesText = rewakeGates(hookEventName);
  const tasteCheckText = tasteCheckRequestPath ? awaitTurnEndTasteCheck(tasteCheckRequestPath, tasteCheckDeadline) : "";
  return [gatesText, tasteCheckText].filter((wakeText) => wakeText).join("\n\n");
}

function rewakeGates(hookEventName: string): string {
  if (hookEventName === "Stop") reconcileCancelledRecorders();
  const outcome = awaitSyncHookOutcome(hookEventName);
  const savedOutput = takeSyncHookOutput(sessionId, hookEventName, payloadDigest(rawPayload));
  if (outcome === SyncHookOutcome.Delivered) {
    // A synchronous block already holds the turn; with no saved output, whether it blocked is unknown.
    if (!savedOutput || rewakeMessage(hookEventName, savedOutput.hookOutput)) return "";
  } else {
    const lateText = rewakeMessage(hookEventName, savedOutput ? savedOutput.hookOutput : runFiringGates());
    if (lateText) return lateText;
  }
  const isWatchGateFiring = process.argv.slice(3).includes(WATCH_GATE_SUBCOMMAND);
  return hookEventName === "Stop" && isWatchGateFiring ? deferredWatchRewake() : "";
}

/**
 * Settles the PRs the watch gate deferred while their provider scan had not answered: waits a bounded time for the
 * answers, then runs the gate again when an unwatched PR is owed. An answer still missing at the deadline stays
 * silent, and the next turn end decides.
 * @returns the wake message for an open, unwatched PR, else "".
 */
function deferredWatchRewake(): string {
  const state = readState(sessionId);
  const unwatchedPrUrls = unwatchedPrs(state);
  const deadline = Date.now() + WATCH_SCAN_WAIT_MS;
  let prStateScan = readPrStateScan(sessionId);
  while (prsDeferredForStateScan(unwatchedPrUrls, state, prStateScan).length > 0 && Date.now() < deadline) {
    waitSync(REWAKE_OUTCOME_POLL_MS);
    prStateScan = readPrStateScan(sessionId);
  }
  const owedWatchPrUrls = resolveOwedWatchPrs(withoutDelegatedPrs(unwatchedPrUrls, state, Date.now()), state, prStateScan);
  if (owedWatchPrUrls.length === 0) return "";
  return rewakeMessage("Stop", watchGate(), WATCH_SCAN_REWAKE_PREFIX);
}

function saveSyncHookOutput(hookOutput: string): void {
  const hookEventName = input.hook_event_name ?? "";
  if (!REWAKE_HOOK_EVENTS.includes(hookEventName)) return;
  try {
    writeSyncHookOutput(sessionId, hookEventName, { payloadDigest: payloadDigest(rawPayload), hookOutput: hookOutput });
  } catch {
    // The companion then re-runs the gates itself, so a failed save costs only the record of a state change.
  }
}

if (sub === REWAKE_SUBCOMMAND) {
  const rewakeText = rewake();
  // Exit code 2 is what makes Claude Code wake the session with an asyncRewake hook's stderr.
  if (rewakeText) {
    process.stderr.write(rewakeText);
    process.exitCode = 2;
  }
} else {
  const runSubcommand = isBackgroundJob(sub) ? backgroundJobs[sub] : (handlers[sub] ?? (() => "{}"));
  const hookOutput = runSubcommand();
  if (!isBackgroundJob(sub)) saveSyncHookOutput(hookOutput);
  process.stdout.write(hookOutput);
}
