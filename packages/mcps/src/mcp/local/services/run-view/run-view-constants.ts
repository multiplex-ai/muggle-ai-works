import type { RunResultStatus } from "../../types/run-result-storage-types.js";
import { LiveStepStatusEnum, RunProgressStatusEnum } from "./run-view-types.js";

/** Directory under the Muggle home that holds one subdirectory per run. */
export const RUN_SESSIONS_DIR_NAME = "sessions";

/** Action script a run writes as it executes; the source of the step list. */
export const ACTION_SCRIPT_FILE_NAME = "action-script.json";

/** Directory holding the frames a run captured, relative to the session directory. */
export const SCREENSHOT_DIR_RELATIVE_PATH = "electron-runtime/screenshot";

/** Extension every captured frame carries. */
export const SCREENSHOT_FILE_EXTENSION = ".jpg";

/**
 * Closing line of every terminal render.
 *
 * A run's frames are the evidence; the terminal cannot show them. Printing the way to see them
 * on every render — not only on failures, and not behind a flag the reader has to already know
 * about — is what stops the next person hand-writing a script to open a screenshot, which is the
 * gap this viewer was built to close.
 */
export const HTML_VIEW_OFFER_LINE = "See the frames: re-run with --html (add --open to open it).";

/** Label on the line linking a published run to its dashboard page. */
export const RUN_VIEW_DASHBOARD_LINK_LABEL = "Open on Muggle AI";

/** Suffix of the file in the MCP temp dir where Studio writes its runtime folder's path when a run starts. */
export const RUNTIME_DIR_MARKER_FILE_SUFFIX = "_runtime_dir.txt";

/** Folder of Studio's runtime folder holding the frames it captured. */
export const RUNTIME_SCREENSHOT_DIR_NAME = "screenshot";

/** Ending of the clean frame Studio captures beside a marked one when the run has a cloud record. */
export const CLEAN_FRAME_FILE_SUFFIX = ".clean.jpg";

/** Folder under the Muggle home holding, per run, the clean frames fetched for progress answers. */
export const RUN_PROGRESS_FRAMES_DIR_NAME = "run-progress-frames";

/** Path segment of the live step trail under a workflow run: `GET /workflowRun/:id/live-steps`. */
export const LIVE_STEPS_PATH_SEGMENT = "live-steps";

/** Cap on each trail read and frame fetch, so an unreachable backend holds an answer at most this long. */
export const RUN_PROGRESS_REQUEST_TIMEOUT_MS = 10 * 1000;

/** Extension a fetched frame takes when its storage URL names none. */
export const FETCHED_FRAME_DEFAULT_EXTENSION = ".jpg";

/** Characters of the storage URL's hash kept in a fetched frame's file name. */
export const FETCHED_FRAME_HASH_LENGTH = 12;

/** Step statuses that count a step as done. */
export const DONE_LIVE_STEP_STATUSES: ReadonlySet<LiveStepStatusEnum> = new Set([
  LiveStepStatusEnum.Passed,
  LiveStepStatusEnum.Failed,
]);

/**
 * How far back a run's record may have last been written and still be in progress (ms). Far longer than any run,
 * its timeout and grace together; bounds the no-id read to recent records instead of the whole run store.
 */
export const RUN_IN_PROGRESS_LOOKBACK_MS = 24 * 60 * 60 * 1000;

/** Local run statuses that mean the run has not ended. */
export const IN_PROGRESS_RUN_STATUSES: ReadonlySet<RunResultStatus> = new Set<RunResultStatus>(["pending", "running"]);

/** Step-text note on a run with no cloud record; the record's failure reason follows. */
export const NO_CLOUD_RECORD_NOTE = "Step text unavailable: the run has no cloud record";

/** Step-text note on a run whose trail holds no step yet. */
export const EMPTY_TRAIL_NOTE =
  "Step text unavailable: the run's cloud record holds no step yet — the first step has not started, or this Studio is too old to publish steps";

/** Step-text note on a run whose trail could not be read; the read's error follows. */
export const TRAIL_UNREADABLE_NOTE = "Step text unavailable: the run's step trail could not be read";

/** Frame note when Studio has not named its runtime folder. */
export const NO_RUNTIME_DIR_NOTE = "No frame: Studio has not named its runtime folder for this run yet";

/** Frame note when the runtime folder holds no frame yet. */
export const NO_RUNTIME_FRAME_NOTE = "No frame: Studio has captured none for this run yet";

/** Frame note when the latest step's clean frame could not be fetched; the fetch's error follows. */
export const FRAME_FETCH_FAILED_NOTE = "No frame: the latest step's clean frame could not be fetched";

/** Sentence marking a fallback frame: no clean capture runs without a record, so the frame may show the action marker. */
export const FALLBACK_FRAME_NOTE = "Newest frame from Studio's runtime folder, not a clean capture: it may show the action marker.";

/** How each in-progress run status reads in an answer. */
export const RUN_PROGRESS_STATUS_LABELS: Readonly<Record<RunProgressStatusEnum, string>> = {
  [RunProgressStatusEnum.Running]: "running",
  [RunProgressStatusEnum.WaitingForPerson]: "waiting for the person",
  [RunProgressStatusEnum.Finishing]: "ended — its result is being recorded; ask again for the post-run view",
  [RunProgressStatusEnum.EndedWithoutResult]: "ended without a result — its launching process died",
};
