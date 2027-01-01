/** Flags of `muggle test-preflight`. */
export interface ITestPreflightFlags {
  /** Repository root; the current directory when omitted. */
  cwd?: string;
  /** What the user asked to test: `ios`, `web`, `both`, a URL, or a path to an app bundle. */
  target?: string;
  /** Where the user asked an iOS test to run: `here` or `infrastructure`. */
  location?: string;
  /** Nobody is there to answer a question. */
  unattended?: boolean;
  /** Print the full result as JSON instead of a summary. */
  json?: boolean;
}
