import {
  WALLET_PACKAGE_LIST_TOOL_NAME,
  WALLET_TOPUP_TOOL_NAME,
} from "../../../shared/recovery-tool-name-constants.js";
import { StudioVerdict } from "../../local/types/enums.js";

/** Human label for each Studio verdict on a run's `**Studio Verdict:**` line. */
export const STUDIO_VERDICT_LABELS: Record<StudioVerdict, string> = {
  [StudioVerdict.Success]: "Passed",
  [StudioVerdict.BugDetected]: "Bug Detected",
  [StudioVerdict.GoalNotAchievable]: "Goal Not Achievable",
  [StudioVerdict.GoalUnachievable]: "Goal Not Achievable",
  [StudioVerdict.Failure]: "Failed",
  [StudioVerdict.Failed]: "Failed",
  [StudioVerdict.Timeout]: "Timed Out",
  [StudioVerdict.InsufficientBalance]: "Insufficient Balance",
};

/** Shown on every run that stopped for an empty balance: the top-up that lets it run again. */
export const OUT_OF_BALANCE_TOP_UP_LINE =
  `**Out of balance:** the wallet ran out of tokens. Offer the user a top-up with \`${WALLET_TOPUP_TOOL_NAME}\` (packages from \`${WALLET_PACKAGE_LIST_TOOL_NAME}\`), then run again.`;

/** Shown on a run that stopped for an empty balance while Muggle AI credit was the model source. */
export const MODEL_SOURCE_CREDIT_STOP_LINE =
  "**Model source:** this run stopped on Muggle AI credit. To run on your own Anthropic key, a local model, or your Claude Code, use `/muggle:muggle-model-source`.";

/** The lifecycle status every recorded action script carries, on failed runs and passed ones alike. */
export const RECORDED_SCRIPT_LIFECYCLE_STATUS = "active";
