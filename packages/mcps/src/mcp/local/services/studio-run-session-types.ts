/** Types for giving each local run its own Studio browser session folder, at {@link ./studio-run-session.ts}. */

/** A capability a packaged Studio lists in its `studio-capabilities.json`. */
export enum StudioCapabilityEnum {
  /** Browses in the session folder named by `MUGGLE_STUDIO_RUN_SESSION_DIR`, so runs may execute side by side. */
  RunSessionDir = "run-session-dir",
  /** Opens the iOS run view (`ios-viewer` mode), which shows a run executing on a Mac pool host. */
  IosViewer = "ios-viewer",
  /** Runs an iOS app on this Mac's simulator (`ios-run` mode). */
  IosRun = "ios-run",
}

/**
 * The Studio a run spawns, resolved once before the run takes its slot, so the slot it takes and the
 * binary it spawns can never disagree.
 *
 * Output shape: `{ electronAppPath: "C:/Users/me/.muggle-ai/electron-app/1.2.3/MuggleAI.exe", isRunSessionDirSupported: true }`
 */
export interface IStudioLaunch {
  /** The executable, or null when none is installed; the run then fails with the install hint. */
  electronAppPath: string | null;
  /** Whether that Studio honors a session folder of the run's own; without it the run must execute alone. */
  isRunSessionDirSupported: boolean;
}
