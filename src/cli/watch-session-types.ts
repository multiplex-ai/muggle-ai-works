/** Options of `muggle watch sessions`. */
export interface WatchSessionsOptions {
  /** List finished and not-started sessions too. */
  all?: boolean;
  json?: boolean;
  /** Session to hide until its next turn. */
  dismiss?: string;
}
