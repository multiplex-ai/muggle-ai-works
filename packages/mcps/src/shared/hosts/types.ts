/** Every coding harness Muggle Works knows, by the id stamped into its config and sent as X-Client-Host. */
export enum HostId {
  ClaudeCode = "claude-code",
  Codex = "codex",
  Cursor = "cursor",
  Windsurf = "windsurf",
  GeminiCli = "gemini-cli",
  VsCode = "vscode",
  CopilotCli = "copilot-cli",
  Kiro = "kiro",
  Junie = "junie",
  Factory = "factory",
  Augment = "augment",
  OpenCode = "opencode",
  Cline = "cline",
  ClaudeDesktop = "claude-desktop",
  QwenCode = "qwen-code",
  KimiCode = "kimi-code",
  DeepSeekTui = "deepseek-tui",
  Unknown = "unknown",
}

/** How Works' tool server reaches a harness. */
export enum ToolsDelivery {
  /** The harness's own plugin or extension system ships the server; no config is written. */
  Plugin = "plugin",
  /** Works writes the server entry into the harness's config file. */
  ConfigFile = "config-file",
}

/** The richest form of Works' workflow knowledge a harness loads. */
export enum KnowledgeDelivery {
  NativeSkills = "native-skills",
  Rules = "rules",
  ServedSkills = "served-skills",
}

/** How Works' guardrails reach a harness. */
export enum GuardrailDelivery {
  BlockingHooks = "blocking-hooks",
  AdvisoryHooks = "advisory-hooks",
  HostIndependent = "host-independent",
}

/** How the PR watcher resumes review follow-ups in a harness. */
export enum FollowUpDispatch {
  Headless = "headless",
  NotifyToResume = "notify-to-resume",
}

/** What a harness gets, derived from its catalog entry. */
export enum HostTier {
  Full = "full",
  Guided = "guided",
  ToolsFirst = "tools-first",
}

/** The directory a harness's config path is relative to. */
export enum HostConfigBase {
  /** The user's home directory. */
  Home = "home",
  /** `$XDG_CONFIG_HOME`, else `~/.config`, on every platform. */
  XdgConfig = "xdg-config",
  /** VS Code's user settings directory (`Code/User` under the platform's app-data directory). */
  VsCodeUser = "vscode-user",
  /** The platform's per-user app-data directory: `%APPDATA%`, `~/Library/Application Support`, or `~/.config`. */
  AppData = "app-data",
}

/** The shape of the server entry a harness expects under its servers key. */
export enum ServerEntryShape {
  /** `{ command, args, env }` */
  CommandArgs = "command-args",
  /** `{ type: "stdio", command, args, env }` */
  TypedStdio = "typed-stdio",
  /** `{ type: "local", command, args, env, tools: ["*"] }` */
  TypedLocalWithTools = "typed-local-with-tools",
  /** `{ type: "local", command: [command, ...args], environment, enabled: true }` */
  CommandArray = "command-array",
}

/** Where and how Works writes its server entry into a harness's JSON config. */
export interface IHostConfigFile {
  base: HostConfigBase;
  /** Path segments below `base`. */
  relativeSegments: readonly string[];
  /** Key of the object holding one entry per server. */
  serversKey: string;
  entryShape: ServerEntryShape;
}

/** One harness as the catalog describes it. */
export interface IHostCatalogEntry {
  id: HostId;
  displayName: string;
  /** Directory whose presence means the harness is installed, relative to `detectionBase`. */
  detectionBase: HostConfigBase;
  detectionSegments: readonly string[];
  toolsDelivery: ToolsDelivery;
  /** Present when `toolsDelivery` is `ConfigFile`. */
  configFile?: IHostConfigFile;
  knowledgeDelivery: KnowledgeDelivery;
  guardrailDelivery: GuardrailDelivery;
  followUpDispatch: FollowUpDispatch;
  /** How a user installs Works when `toolsDelivery` is `Plugin`. */
  pluginInstallHint?: string;
}

/** The platform facts config paths resolve against. */
export interface IHostPathEnvironment {
  homeDirectory: string;
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
}

/** The server entry Works registers, before a harness's shape is applied. */
export interface IMuggleServerCommand {
  command: string;
  args: readonly string[];
  env: Readonly<Record<string, string>>;
}

/** Outcome of registering or removing Works in one harness. */
export enum HostConfigChange {
  Added = "added",
  Updated = "updated",
  Unchanged = "unchanged",
  Removed = "removed",
  Absent = "absent",
  SkippedInvalidConfig = "skipped-invalid-config",
  SkippedPluginDelivered = "skipped-plugin-delivered",
}

/** One harness's result from an install or uninstall. */
export interface IHostConfigResult {
  hostId: HostId;
  configPath?: string;
  change: HostConfigChange;
  detail?: string;
}
