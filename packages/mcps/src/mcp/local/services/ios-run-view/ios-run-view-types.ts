/** What happened when the iOS run view was asked to open. */
export enum IosRunViewOpenOutcomeEnum {
  /** Studio started on the run view. */
  Opened = "opened",
  /** The showElectronBrowser preference keeps Studio windows closed. */
  HiddenByPreference = "hidden_by_preference",
  /** No Studio is installed. */
  StudioMissing = "studio_missing",
  /** The installed Studio predates the iOS run view. */
  StudioTooOld = "studio_too_old",
}

/**
 * The result of asking for the iOS run view.
 *
 * Output shape: `{ outcome: "opened", electronAppPath: "C:/Users/me/.muggle-ai/electron-app/1.2.3/MuggleAI.exe" }`
 */
export interface IIosRunViewOpenResult {
  /** What happened. */
  outcome: IosRunViewOpenOutcomeEnum;
  /** The Studio executable started or found, when one is installed. */
  electronAppPath: string | null;
}
