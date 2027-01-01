import { UsageTapOutcome } from "../watch/register/types.js";

/** What `muggle watch usage-tap` prints for each outcome. */
export const USAGE_TAP_MESSAGES: Record<UsageTapOutcome, string> = {
  [UsageTapOutcome.Installed]: "Claude's status line now saves your usage for the watch; your own status line still runs",
  [UsageTapOutcome.AlreadyInstalled]: "Claude's status line already saves your usage",
  [UsageTapOutcome.Removed]: "Claude's status line is back to your own command",
  [UsageTapOutcome.NotInstalled]: "Claude's status line was not saving your usage",
  [UsageTapOutcome.SettingsUnreadable]: "Claude's settings.json could not be edited safely; nothing was changed",
};
