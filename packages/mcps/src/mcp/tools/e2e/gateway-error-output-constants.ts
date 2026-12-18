import {
  WALLET_PACKAGE_LIST_TOOL_NAME,
  WALLET_TOPUP_TOOL_NAME,
} from "../../../shared/recovery-tool-name-constants.js";

/** Backend error-body code of a project that used its monthly token cap. */
export const PROJECT_TOKEN_CAP_REACHED_BODY_CODE = "PROJECT_TOKEN_CAP_REACHED";

/** Next step on an empty wallet the caller may top up. */
export const TOP_UP_NEXT_STEP =
  `Offer the user a top-up: \`${WALLET_TOPUP_TOOL_NAME}\` opens checkout for a package from \`${WALLET_PACKAGE_LIST_TOOL_NAME}\`; run again once it is paid.`;

/** Next step on an empty organization wallet the caller may not top up. */
export const ASK_OWNER_TO_TOP_UP_NEXT_STEP =
  "Only an owner of the paying organization can add tokens: ask them to top up, then run again.";

/** Next step on a project at its monthly token cap. */
export const RAISE_PROJECT_CAP_NEXT_STEP =
  "Ask the project owner to raise the project's monthly token cap, or wait for next month's allowance.";
