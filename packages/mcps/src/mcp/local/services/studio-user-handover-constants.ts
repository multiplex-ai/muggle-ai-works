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
  "Only an interactive run with its window shown may ask the person to act in the Muggle Test window (e.g. type a code their phone received) and waits for them; the run time limit does not count that wait. A shown window alone never makes a run ask.";

/** The sentence the execute tools' descriptions carry about interactive mode, which their input schema leaves undescribed. */
export const INTERACTIVE_MODE_TOOL_GUIDANCE =
  "interactive: true is an explicit opt-in that only muggle-browser-task passes, with the person in this chat (never a test run or a background agent): the call returns as soon as the run waits. At a confirmation, code, account, card or payment, Muggle Works asks the person itself (the host's form or its secret entry page) or returns the request for you to ask in this chat; follow what the report says, answer with muggle-local-run-handover-respond only on the person's explicit answer and never with an account, card or payment value, then call muggle-local-run-wait. A handover (act in the Muggle Test window) still needs the window shown. Off by default, and any value but true is off: the call blocks until the run ends and the run never asks anyone, window shown or not. It signs in only with what it was given (secrets, secret groups, the login profile, the local safe's saved accounts and cards); at a sign-in it cannot pass it fails at once, and the report's Credentials line gives the step, the site, missing or rejected with its code (needs_account, invalid_credentials) and the fix.";
