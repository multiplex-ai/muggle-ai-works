/** Flags of `muggle host list`. */
export interface IHostListFlags {
  json?: boolean;
}

/** Flags of `muggle host install` and `muggle host uninstall`. */
export interface IHostConfigFlags {
  /** Catalog ids to act on; none means every detected harness (install) or every catalog harness (uninstall). */
  host?: string[];
  json?: boolean;
}

/** Flags of `muggle host print`. */
export interface IHostPrintFlags {
  /** Catalog id whose config shape to print; none prints the generic MCP client form. */
  host?: string;
}

/** One catalog harness as `muggle host list` reports it. */
export interface IHostListing {
  id: string;
  displayName: string;
  tier: string;
  isDetected: boolean;
  toolsDelivery: string;
  configPath?: string;
  pluginInstallHint?: string;
}
