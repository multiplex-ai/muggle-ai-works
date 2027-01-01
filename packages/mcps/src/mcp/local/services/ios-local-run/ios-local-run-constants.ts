import { IosAppProblem } from "../../../../shared/ios-build/index.js";

export const DEFAULT_IOS_RUN_TIMEOUT_MS = 900_000;
export const DEFAULT_IOS_RUN_MAX_STEPS = 40;
export const IOS_RUN_STEP_TIMEOUT_MS = 90_000;

/** Added to the run's own limit, which Studio enforces: making and deleting a simulator can take minutes. */
export const IOS_RUN_SIMULATOR_ALLOWANCE_MS = 600_000;

/** Above the sum of Studio's own limits for the check's steps. */
export const IOS_PROOF_TIMEOUT_MS = 600_000;

/** Where Studio leaves the run's steps, inside its runtime folder. */
export const IOS_ACTION_SCRIPT_RELATIVE_PATH = "actionscripts/action-script.json";

/** An error line Studio logs; the one before it quits says why. */
export const STUDIO_ERROR_LINE = /^\S+ Error - ([\s\S]*?)\.? Stack: /gm;
export const STUDIO_FORCED_EXIT_PREFIX = "Force quitting: ";
/** Forced exits that say how Studio closed, not why the run ended. */
export const STUDIO_CLOSING_PROBLEMS: readonly string[] = ["App.exit() timed out", "Graceful shutdown failed"];

export const SIMULATOR_MAY_REMAIN =
  "A test simulator may remain on this Mac, because Studio was killed before it confirmed deleting it.";

export const IOS_RUN_RESULT_FILE_SUFFIX = "_ios_result.json";

export const REDACTED_SECRET = "[secret]";

export const IOS_SETUP_NEXT_STEP = "To set it up, run `muggle ios-setup`.";
export const STUDIO_MISSING_REFUSAL = "No Muggle AI Studio is installed. Run `muggle setup`, then run the test again.";
export const STUDIO_TOO_OLD_REFUSAL =
  "The installed Muggle AI Studio cannot run iOS tests on this Mac. Run `muggle upgrade`, then run the test again.";

export const IOS_APP_NEXT_STEP = "Build the app with `muggle ios-build`, then pass the app path it prints.";

const INCOMPLETE_APP = "is not a complete iOS app";

export const IOS_APP_PROBLEM_LABELS: Record<IosAppProblem, string> = {
  [IosAppProblem.Missing]: "does not exist",
  [IosAppProblem.Several]: INCOMPLETE_APP,
  [IosAppProblem.DeviceBuild]: "was built for a device, not the simulator",
  [IosAppProblem.UnknownPlatform]: "was not built for the iOS simulator",
  [IosAppProblem.Incomplete]: INCOMPLETE_APP,
  [IosAppProblem.NotRebuilt]: INCOMPLETE_APP,
};
