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
  Codewhale = "codewhale",
  MistralVibe = "mistral-vibe",
  GrokBuild = "grok-build",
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
  /** `$VIBE_HOME`, else `~/.vibe`: Mistral Vibe's home, which the variable moves. */
  VibeHome = "vibe-home",
  /** `$GROK_HOME`, else `~/.grok`: xAI Grok Build's home, which the variable moves. */
  GrokHome = "grok-home",
}

/** The file format of a harness config. */
export enum ConfigFormat {
  Json = "json",
  Toml = "toml",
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
  /** One array-of-tables element: `{ name, transport: "stdio", command, args, env }` */
  NamedStdioTable = "named-stdio-table",
}

/** How a TOML config holds its servers. */
export enum TomlServersLayout {
  /** One `[[serversKey]]` element per server, named by its `name` key. */
  ArrayOfTables = "array-of-tables",
  /** One `[serversKey.<name>]` table per server, keyed by its name. */
  KeyedTables = "keyed-tables",
}

/** Where and how Works writes its server entry into a harness's config. */
export interface IHostConfigFile {
  base: HostConfigBase;
  /** Path segments below `base`. */
  relativeSegments: readonly string[];
  format: ConfigFormat;
  /** Key holding the servers: a table keyed by server name, or an array of tables for `NamedStdioTable`. */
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

/** A TOML config edit Works decided on: the outcome, and the whole new text when the file must be written. */
export interface ITomlConfigEdit {
  change: HostConfigChange;
  /** Present only when the file must be written. */
  nextConfigText?: string;
  detail?: string;
}

/** One harness's result from an install or uninstall. */
export interface IHostConfigResult {
  hostId: HostId;
  configPath?: string;
  change: HostConfigChange;
  detail?: string;
}

/** What an install would do to one harness: its result, and the whole new config text when the file must be written. */
export interface IHostConfigInstallPlan {
  outcome: IHostConfigResult;
  /** Present only when the file must be written. */
  nextConfigText?: string;
}
