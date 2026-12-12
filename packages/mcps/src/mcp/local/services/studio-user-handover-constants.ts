/** Prefix of the stdout line on which Studio prints that a run starts or stops waiting for the person at the computer. */
export const STUDIO_USER_HANDOVER_STDOUT_PREFIX = "[muggle-user-handover]";

/** Shortest handover time limit a caller may set, in seconds. */
export const USER_HANDOVER_TIMEOUT_MIN_SECONDS = 60;

/** Longest handover time limit a caller may set, in seconds; also the wait assumed when Studio names none. */
export const USER_HANDOVER_TIMEOUT_MAX_SECONDS = 1800;

/** Studio's own handover time limit when the caller sets none, in seconds. */
export const USER_HANDOVER_TIMEOUT_DEFAULT_SECONDS = 300;

/**
 * How long past a handover's own time limit the run time limit stays paused, so Studio can report the wait's end
 * before the run is counted again.
 */
export const USER_HANDOVER_END_REPORT_GRACE_MS = 30_000;

/** How the execute tools describe `userHandoverTimeoutSeconds`. */
export const USER_HANDOVER_TIMEOUT_INPUT_DESCRIPTION = `Seconds an attended run waits for the person at a handover step; default ${USER_HANDOVER_TIMEOUT_DEFAULT_SECONDS} (Studio's own).`;

/** The sentence the execute tools' descriptions carry about handovers. */
export const USER_HANDOVER_TOOL_GUIDANCE =
  "An attended run (window shown) may ask the person to act in the Muggle Test window (e.g. type a code their phone received) and waits for them; the run time limit does not count that wait.";

/** The sentence the execute tools' descriptions carry about interactive mode, which their input schema leaves undescribed. */
export const INTERACTIVE_MODE_TOOL_GUIDANCE =
  "interactive: true, only when the person is in this chat and the window is shown (never from a background agent): the call returns as soon as the run waits (a handover, a confirmation, a code, an account or card) with what it waits for; answer with muggle-local-run-handover-respond on the person's explicit answer, then muggle-local-run-wait. Off by default: the call blocks until the run ends.";
