/** Options of `muggle watch park`. */
export interface WatchParkOptions {
  /** Every finished session idle for a day, instead of named ones. */
  finished?: boolean;
  dryRun?: boolean;
}

/** Options of `muggle watch sessions`. */
export interface WatchSessionsOptions {
  /** List finished and not-started sessions too. */
  all?: boolean;
  json?: boolean;
  /** Session to hide until its next turn. */
  dismiss?: string;
}
