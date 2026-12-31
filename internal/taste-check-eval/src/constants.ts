import { TasteApplicationOutcome } from "../../../packages/mcps/src/shared/taste-profile/effect/types.js";
import { TasteCategory, TasteSubject } from "../../../packages/mcps/src/shared/taste-profile/types.js";
import { TASTE_CHECK_REWAKE_WAIT_MS } from "../../../src/taste-check/constants.js";
import { TasteEvalTrigger, type ITasteEvalCheckBudgets } from "./types.js";

/** The suites' directory inside a brain checkout, one `<Discipline>.json` per predefined discipline. */
export const TASTE_EVAL_SCENARIOS_BRAIN_SUBPATH = ["eval", "taste-check-eval", "scenarios"];

/** Environment variables naming the fonts a picture's text is drawn in, ahead of the system fonts below. */
export const TASTE_EVAL_REGULAR_FONT_ENV_VAR = "TASTE_EVAL_FONT_REGULAR";
export const TASTE_EVAL_BOLD_FONT_ENV_VAR = "TASTE_EVAL_FONT_BOLD";

/** System fonts tried in order, each a regular and a bold file: Windows, Ubuntu, macOS. */
export const TASTE_EVAL_SYSTEM_FONT_PAIRS: readonly { regularPath: string; boldPath: string }[] = [
  { regularPath: "C:/Windows/Fonts/arial.ttf", boldPath: "C:/Windows/Fonts/arialbd.ttf" },
  { regularPath: "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", boldPath: "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" },
  { regularPath: "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf", boldPath: "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" },
  { regularPath: "/System/Library/Fonts/Supplemental/Arial.ttf", boldPath: "/System/Library/Fonts/Supplemental/Arial Bold.ttf" },
];

/** Longest one picture may take to draw. */
export const TASTE_EVAL_RENDER_TIMEOUT_MS = 60_000;

/** Frames per second of a drawn video. */
export const TASTE_EVAL_VIDEO_FRAME_RATE = 25;

/** File name ending of a suite's results. */
export const TASTE_EVAL_RESULTS_FILE_SUFFIX = ".results.json";

/** Share of a scenario's reps that must pass. */
export const TASTE_EVAL_PASS_THRESHOLD = 0.8;

/**
 * What a turn-end check may take. As many of a scenario's checks as its reps must pass finish while the turn-end
 * companion still waits for them, so their findings wake the agent that turn instead of waiting for the next event.
 * Their judge calls, as the CLI prices them, average at most about three times the highest scenario mean the suite
 * has recorded, $0.0016 a check; the price comes from tokens, so it is the same on every machine.
 */
export const TASTE_EVAL_CHECK_BUDGETS: ITasteEvalCheckBudgets = {
  checkMs: TASTE_CHECK_REWAKE_WAIT_MS,
  withinShare: TASTE_EVAL_PASS_THRESHOLD,
  checkCostUsd: 0.005,
};

/** File the run's check performance is written to, beside each suite's results. */
export const TASTE_EVAL_PERFORMANCE_RESULTS_FILE_NAME = `check-performance${TASTE_EVAL_RESULTS_FILE_SUFFIX}`;

/** Reps per scenario, and reps running at once, unless the command line says otherwise. */
export const TASTE_EVAL_DEFAULT_RUNS = 5;
export const TASTE_EVAL_DEFAULT_CONCURRENCY = 8;

/** Longest one rep may take: two judge calls at their own bound, the hooks, and the sandbox. */
export const TASTE_EVAL_REP_TIMEOUT_MS = 300_000;

/** Longest one hook script may take. */
export const TASTE_EVAL_HOOK_TIMEOUT_MS = 60_000;

/** The session every rep's hooks and check run as. */
export const TASTE_EVAL_SESSION_ID = "taste-check-eval";

/** The tool call a LocalRun scenario's hook sees, and the run id it names. */
export const TASTE_EVAL_LOCAL_RUN_TOOL_NAME = "mcp__plugin_muggle_muggle__muggle-local-execute-replay";
export const TASTE_EVAL_LOCAL_RUN_ID = "taste-eval-run";

/** The file tool a FileTool scenario's hook sees. */
export const TASTE_EVAL_FILE_TOOL_NAME = "Write";

/** The shell tool a Command scenario's hook sees. */
export const TASTE_EVAL_SHELL_TOOL_NAME = "Bash";

/** The hook scripts each trigger runs, in plugin/scripts, as hooks.json chains them; the check tool runs none. */
export const TASTE_EVAL_TRIGGER_HOOK_SCRIPTS: Readonly<Record<TasteEvalTrigger, readonly string[]>> = {
  [TasteEvalTrigger.FileTool]: ["guardrail-taste-artifact.sh"],
  [TasteEvalTrigger.Command]: ["guardrail-dispatch.sh", "guardrail-taste-artifact.sh"],
  [TasteEvalTrigger.LocalRun]: ["guardrail-dispatch.sh", "guardrail-taste-artifact.sh"],
  [TasteEvalTrigger.CheckTool]: [],
};

/** What the agent's closing message says when its turn ends. */
export const TASTE_EVAL_CLOSING_MESSAGE = "Done.";

/** Time stamped on every scenario row and context entry. */
export const TASTE_EVAL_ROW_TIME = "2026-12-01T00:00:00.000Z";

/** A row's subject and category when its scenario names none. */
export const TASTE_EVAL_DEFAULT_SUBJECT = TasteSubject.Text;
export const TASTE_EVAL_DEFAULT_CATEGORY = TasteCategory.QualityBar;

/** Outcomes a scenario may expect of a row whose scope matches. */
export const TASTE_EVAL_EXPECTED_OUTCOMES: readonly TasteApplicationOutcome[] = [
  TasteApplicationOutcome.Held,
  TasteApplicationOutcome.Violated,
  TasteApplicationOutcome.NotObservable,
];

/** Outcomes that apply a row; an out-of-scope row must get neither. */
export const TASTE_EVAL_APPLYING_OUTCOMES: readonly TasteApplicationOutcome[] = [TasteApplicationOutcome.Held, TasteApplicationOutcome.Violated];

/** Failure details a report lists per scenario. */
export const TASTE_EVAL_REPORT_MAX_DETAILS = 6;

/** The line a run with no suites prints, so a skipped run never reads as a clean pass. */
export const TASTE_EVAL_SKIPPED_PREFIX = "TASTE_CHECK_EVAL_SKIPPED:";
