/** Backend error-body code of a project that used its monthly token cap. */
export const PROJECT_TOKEN_CAP_REACHED_BODY_CODE = "PROJECT_TOKEN_CAP_REACHED";

/** Next step on an empty wallet the caller may top up. */
export const TOP_UP_NEXT_STEP =
  "The top-up is the owner's step: raise an owner `wallet` request with the billing link, never a checkout, then run again once the owner answers.";

/** Next step on an empty organization wallet the caller may not top up. */
export const ASK_OWNER_TO_TOP_UP_NEXT_STEP =
  "Only an owner of the paying organization can add tokens: ask them to top up, then run again.";

/** Next step on a project at its monthly token cap. */
export const RAISE_PROJECT_CAP_NEXT_STEP =
  "Ask the project owner to raise the project's monthly token cap, or wait for next month's allowance.";
