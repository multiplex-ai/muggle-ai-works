import { IosRunViewOpenOutcomeEnum } from "./ios-run-view-types.js";

/** Studio run mode that opens the iOS run view. */
export const IOS_VIEWER_RUN_MODE = "ios-viewer";

/** Studio flag naming the run the view follows. */
export const IOS_RUN_ID_FLAG = "--ios-run-id";

/** Studio flag naming the backend origin the view reads the run from. */
export const IOS_VIEWER_BACKEND_URL_FLAG = "--backend-url";

/** Studio flag naming the project the view's start panel creates runs in. */
export const IOS_VIEWER_PROJECT_ID_FLAG = "--project-id";

/** File name prefix of the sign-in the view's Studio reads at start. */
export const IOS_VIEWER_AUTH_FILE_PREFIX = "ios-viewer-auth-";

/** What the open tool tells the agent for each outcome. */
export const IOS_RUN_VIEW_OUTCOME_MESSAGES: Record<IosRunViewOpenOutcomeEnum, string> = {
  [IosRunViewOpenOutcomeEnum.Opened]: "Studio's iOS run view is open.",
  [IosRunViewOpenOutcomeEnum.HiddenByPreference]:
    "Studio's iOS run view stays closed: the showElectronBrowser preference is never. Poll muggle-remote-ios-run-get for the verdict.",
  [IosRunViewOpenOutcomeEnum.StudioMissing]: "No Muggle AI Studio is installed. Run `muggle setup`, then open the view again.",
  [IosRunViewOpenOutcomeEnum.StudioTooOld]:
    "The installed Muggle AI Studio predates the iOS run view. Run `muggle upgrade`, then open the view again.",
};
