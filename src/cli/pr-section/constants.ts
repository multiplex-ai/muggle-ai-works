/**
 * Display constants for the PR evidence block. Kept out of render.ts so the
 * emitters hold only layout logic.
 */

import { RepairHoldKindEnum, RunSummaryVerdictStatusEnum } from "./types.js";

/** Width of the per-test ending screenshot, shown below the steps collapsible. */
export const DETAIL_IMAGE_WIDTH = 720;

/** Width of a step's screenshot, shown when that step is expanded. */
export const STEP_IMAGE_WIDTH = 640;

/**
 * Step counts above this render an elided list instead of every step. Each step
 * carries its own screenshot, so a long run would otherwise bury the ending
 * screen and push the body over the overflow budget.
 */
export const STEP_LIST_ELISION_THRESHOLD = 20;

/** Steps shown from the start of an elided list. */
export const STEP_LIST_HEAD_COUNT = 12;

/** Steps shown from the end of an elided list, where a failure lands. */
export const STEP_LIST_TAIL_COUNT = 8;

/**
 * The internal element reference the agent writes into a step's explanation,
 * in either of the forms recorded runs use ("… link with element id [3] to …",
 * "… field with element id #0."). Meaningless to a reviewer — and GitHub
 * autolinks a bare `#0` as an issue — so it is dropped from the rendered step.
 */
export const STEP_ELEMENT_ID_SUFFIX = /\s*with element id (?:\[\d+\]|#\d+)/g;

/**
 * Leads each step's collapsible row. GitHub's disclosure triangle is small and only the cursor change on hover
 * says a row opens, so the camera tells a reader at a glance that each row holds a screenshot.
 */
export const STEP_SCREENSHOT_MARKER = "📷";

/** Leads the run's closing summary row, so it reads as the run's finish line rather than one more action. */
export const RUN_SUMMARY_MARKER = "🏁";

/** How the summary row names each verdict the run's summarizer can stamp. */
export const RUN_SUMMARY_VERDICT_STATUS_LABELS: Readonly<Record<RunSummaryVerdictStatusEnum, string>> = {
  [RunSummaryVerdictStatusEnum.Success]: "✅ Success",
  [RunSummaryVerdictStatusEnum.BugDetected]: "❌ Bug detected",
  [RunSummaryVerdictStatusEnum.GoalUnachievable]: "⚠️ Goal unachievable",
};

/** Heads the summary's list of failing cases the repair loop left unrepaired. */
export const REPAIR_HOLD_HEADING = "**Not auto-repaired**";

/** Leads each unrepaired case's line, so it reads as paused rather than as one more failure. */
export const REPAIR_HOLD_MARKER = "⏸️";

/** Heads the summary's list of areas the run left untested while their project decision is open. */
export const SKIPPED_AREA_HEADING = "**Areas not tested**";

/** Leads each untested area's line, so it reads as not run rather than as a failure. */
export const SKIPPED_AREA_MARKER = "⏭️";

/** How the walkthrough names each reason the repair loop held a case back. */
export const REPAIR_HOLD_KIND_LABELS: Readonly<Record<RepairHoldKindEnum, string>> = {
  [RepairHoldKindEnum.TemporaryBlocker]: "temporary blocker",
  [RepairHoldKindEnum.OwnerDecision]: "needs the owner's decision",
  [RepairHoldKindEnum.BudgetSpent]: "repair budget spent",
};

/** Ends the step list of a run whose action script holds no summary step. */
export const MISSING_RUN_SUMMARY_TEXT =
  "⚠️ **No summary step** — the run ended before it summarized its result; open the run on Muggle AI for its last state.";

/** Leads the run row of an entry that has no run page, ahead of the reason it has none. */
export const RUN_PAGE_UNAVAILABLE_LABEL = "Run page unavailable";

/** Separates one test's details from the next; GitHub renders it as a full-width rule. */
export const TEST_DETAILS_DIVIDER = "---";

/** Joins a short ID to the text it labels, as in `TC-42 · Checkout`. */
export const SHORT_ID_LABEL_SEPARATOR = " · ";

/** Prefix of the in-page anchor on each test's details; the summary's "see details" links point at it. */
export const TEST_DETAILS_ANCHOR_PREFIX = "muggle-test-";

/** Displayed width of each screenshot when a step shows its before and after side by side. */
export const STEP_PAIR_IMAGE_WIDTH = 420;

/** GitHub rejects a comment longer than 65,536 characters; the overflow comment stays under this with headroom. */
export const MAX_COMMENT_BYTES = 64_000;

/** A full 40-hex commit id; anything else a run result records is not trusted as a served commit. */
export const FULL_COMMIT_SHA_PATTERN = /^[0-9a-f]{40}$/;

/** The run status a baseline must have ended on. */
export const BASELINE_FAILED_STATUS = "failed";
