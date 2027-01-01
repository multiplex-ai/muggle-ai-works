/** Flags of `muggle watch tick`. */
export interface WatchTickFlags {
  /** Commander's `--no-auto-reload` negation: false stops a plugin change from starting a reload fan-out. */
  autoReload: boolean;
  /** Commander's `--no-recovery` negation: false reports dead watchers without resuming their owners. */
  recovery: boolean;
  /** Commander's `--no-remote-control` negation: false reports sessions off Remote Control without restarting them. */
  remoteControl: boolean;
  /** Commander's `--no-limit-resume` negation: false reports sessions a usage limit cut off without continuing them. */
  limitResume: boolean;
  /** Commander's `--no-mcp-recover` negation: false reports sessions missing their Muggle MCP server without restarting them. */
  mcpRecover: boolean;
  /** Print the full snapshot as JSON instead of a summary line. */
  json?: boolean;
}

/** Flags of `muggle watch status`. */
export interface WatchStatusFlags {
  /** Print the stored snapshot as JSON. */
  json?: boolean;
}

/** Flags of `muggle watch reload-plugins`. */
export interface WatchReloadPluginsFlags {
  /** Show what each session would get without respawning anything. */
  dryRun?: boolean;
  /** Print the report as JSON. */
  json?: boolean;
}

/** Flags of `muggle watch install`. */
export interface WatchInstallFlags {
  /** Remove the scheduled task instead; the ledger is kept. */
  uninstall?: boolean;
  /** Commander's `--no-wait` negation: false returns once the task is registered, before its first tick. */
  wait: boolean;
  /** Act on the saved `autoInstallWatchService` value, as an install or upgrade does. */
  fromPreference?: boolean;
  /** Act on the value `muggle init` just saved: like `fromPreference`, except `never` removes a scheduled watch. */
  fromInitChoice?: boolean;
}

/** Flags of `muggle watch audit`. */
export interface WatchAuditFlags {
  /** Print the audit as JSON. */
  json?: boolean;
}

/** Flags of `muggle watch ui`. */
export interface WatchUiFlags {
  /** Open the printed address in the default browser; without it nothing opens. */
  open?: boolean;
  /** Stop the control plane that is running instead of starting one. */
  stop?: boolean;
  /** Minutes with no request before the control plane stops itself. */
  idleMinutes?: string;
  /** Serve sample data from a temp fixture home instead of this machine's real service. */
  fixture?: boolean;
  /** A fixed port for `--fixture`, so a recorded browser test finds the same address. */
  port?: string;
  /** A fixed token for `--fixture`, so a recorded browser test opens the same address. */
  token?: string;
  /** Lets `--fixture` honour `--open`, which it otherwise refuses. */
  allowOpen?: boolean;
}

/** Flags of `muggle watch register` and `muggle watch unregister`. */
export interface WatchSlotFlags {
  /** The PR-watch slot dir, e.g. `~/.muggle-ai/muggle-do/sessions/<slug>`. */
  slot: string;
}
