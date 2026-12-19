import { AUTH_POLL_TOOL_NAME, SIGN_IN_AGAIN_NEXT_STEP } from "../../../shared/recovery-tool-name-constants.js";

/** Read when the login wait ends before the browser sign-in was confirmed. */
export const LOGIN_WAIT_TIMEOUT_MESSAGE =
  `Timed out waiting for browser login confirmation. Finish signing in in the browser, then call \`${AUTH_POLL_TOOL_NAME}\` to continue.`;

/** Read when the sign-in code expired before the user confirmed it. */
export const DEVICE_CODE_EXPIRED_MESSAGE = `The sign-in code expired before sign-in finished. ${SIGN_IN_AGAIN_NEXT_STEP}`;

/** Read when the user denied the sign-in in the browser. */
export const DEVICE_CODE_DENIED_MESSAGE = `Sign-in was denied in the browser. ${SIGN_IN_AGAIN_NEXT_STEP}`;
