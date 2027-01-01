import { PreferenceKey } from "../../../packages/mcps/src/shared/preferences-types.js";
import { BYTES_PER_GB, DEFAULT_MIN_FREE_MEMORY_GB } from "../../memory-wait/constants.js";
import { SessionHealth } from "../register/types.js";
import { WatchCapability } from "./types.js";

/** The preference each capability is switched by. */
export const CAPABILITY_PREFERENCE_KEYS: Record<WatchCapability, PreferenceKey> = {
  [WatchCapability.RestoreSessions]: PreferenceKey.WatchRestoreSessions,
  [WatchCapability.RelinkRemoteControl]: PreferenceKey.WatchRelinkRemoteControl,
  [WatchCapability.AlignTitles]: PreferenceKey.WatchAlignTitles,
  [WatchCapability.ArmOpenPullRequests]: PreferenceKey.WatchArmPullRequests,
  [WatchCapability.RestartReapedWork]: PreferenceKey.WatchRestartReapedWork,
  [WatchCapability.NudgeSessions]: PreferenceKey.WatchNudgeSessions,
  [WatchCapability.MonitorLocalE2e]: PreferenceKey.WatchMonitorLocalE2e,
};

/** How status and the control plane name each capability. */
export const CAPABILITY_LABELS: Record<WatchCapability, string> = {
  [WatchCapability.RestoreSessions]: "Restore offline sessions",
  [WatchCapability.RelinkRemoteControl]: "Relink Remote Control",
  [WatchCapability.AlignTitles]: "Align claude.ai titles",
  [WatchCapability.ArmOpenPullRequests]: "Arm open pull requests",
  [WatchCapability.RestartReapedWork]: "Restart reaped work",
  [WatchCapability.NudgeSessions]: "Nudge idle sessions",
  [WatchCapability.MonitorLocalE2e]: "Monitor local E2E",
};

/** Restarts of one offline session inside `RESTORE_RESTART_WINDOW_MS`, failed ones included, so a session that will not stay up is left alone. */
export const RESTORE_MAX_RESTARTS = 2;

/** The window `RESTORE_MAX_RESTARTS` counts over. */
export const RESTORE_RESTART_WINDOW_MS = 24 * 60 * 60_000;

/** Wait after restoring a session before it is tried again, so a slow start is not counted as a failure. */
export const RESTORE_RESTART_COOLDOWN_MS = 30 * 60_000;

/** Background jobs Claude ran for Muggle Studio, named so; they are Studio's to manage. */
export const STUDIO_SESSION_NAME_PREFIX = "muggle-studio-claude-code-";

/** A running session can write its old title back after a restart, so a second attempt is allowed and no more. */
export const TITLE_ALIGN_MAX_ATTEMPTS = 2;

/** The window `TITLE_ALIGN_MAX_ATTEMPTS` counts over. */
export const TITLE_ALIGN_ATTEMPT_WINDOW_MS = 7 * 24 * 60 * 60_000;

/** A pull request untouched for this long is left unwatched: its work is someone's to pick up by hand. */
export const PULL_REQUEST_STALE_MS = 14 * 24 * 60 * 60_000;

/** Open pull requests one `gh search prs` call lists. */
export const AUTHORED_PULL_REQUEST_LIMIT = 100;

/** How long a pull request with no identifiable owner waits before its owner is looked for again. */
export const PULL_REQUEST_OWNER_RECHECK_MS = 6 * 60 * 60_000;

/** Transcript bytes the owner search may read in one tick, so a backlog of unwatched pull requests is worked off over several. */
export const OWNER_SEARCH_BYTE_BUDGET = 256 * 1024 * 1024;

/** The one prompt a session whose background work the reaper killed is woken with. */
export const REAPED_WORK_WAKE_PROMPT =
  "Claude Code's low-memory reaper stopped your background work and free memory is back above the restart threshold. Restart that work now, as the background commands it was.";

/** Wakes of one session for reaped work inside `REAPED_WORK_WAKE_WINDOW_MS`, failed ones included. */
export const REAPED_WORK_MAX_WAKES = 2;

/** The window `REAPED_WORK_MAX_WAKES` counts over. */
export const REAPED_WORK_WAKE_WINDOW_MS = 24 * 60 * 60_000;

/** Nudges one session gets inside `NUDGE_WINDOW_MS`, failed ones included, and how many without progress raise an alert. */
export const MAX_NUDGES = 2;

/** The window `MAX_NUDGES` counts over. */
export const NUDGE_WINDOW_MS = 24 * 60 * 60_000;

/** Health states that end a run of nudges: the session finished, asked for the user, or waits on a pull request. */
export const SETTLED_HEALTH_STATES: readonly SessionHealth[] = [SessionHealth.Finished, SessionHealth.NeedsYou, SessionHealth.Watching];

/** Nudges without a new commit, inside `NUDGE_STALL_WINDOW_MS`, after which a session is left to the user however its next step is worded. */
export const MAX_NUDGES_WITHOUT_COMMIT = 4;

/** The window `MAX_NUDGES_WITHOUT_COMMIT` counts over. */
export const NUDGE_STALL_WINDOW_MS = 7 * 24 * 60 * 60_000;

/** Characters of a recorded next step a nudge quotes. */
export const NUDGE_NEXT_STEP_MAX_LENGTH = 500;

/** The keep-down list, in the watch dir. */
export const KEEP_DOWN_FILE = "keep-down.json";


/** Free memory every restart or wake the service makes waits for: the reaped-work threshold, its one source. */
export const MIN_FREE_MEMORY_BYTES_FOR_RESTART = DEFAULT_MIN_FREE_MEMORY_GB * BYTES_PER_GB;

/** Shortest prefix of a session id a reference may be, so `ab` never matches half the machine. */
export const MIN_SESSION_REF_LENGTH = 8;
