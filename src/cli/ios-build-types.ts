/** Flags of `muggle ios-build`. */
export interface IosBuildFlags {
  /** The app's directory; the current directory when omitted. */
  appDir?: string;
  /** Overrides the remembered or suggested build command. */
  command?: string;
  /** Where the command leaves the app. */
  appPath?: string;
  /** Fingerprint of the command the user accepted. */
  approve?: string;
  json?: boolean;
}
