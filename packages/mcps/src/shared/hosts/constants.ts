import {
  ConfigFormat,
  FollowUpDispatch,
  GuardrailDelivery,
  HostConfigBase,
  HostId,
  KnowledgeDelivery,
  ServerEntryShape,
  ToolsDelivery,
} from "./types.js";
import type { IHostCatalogEntry } from "./types.js";

/** Environment variable a harness config sets to name its host outright; the MCP server reports it as X-Client-Host. */
export const MCP_HOST_ENV_VAR = "MUGGLE_MCP_HOST";

/** Name of Works' entry in every harness's servers object. */
export const MUGGLE_SERVER_NAME = "muggle";

/** Command a harness runs to start Works' tool server. */
export const MUGGLE_SERVER_COMMAND = "muggle";

/** Arguments to `MUGGLE_SERVER_COMMAND` that start the tool server over stdio. */
export const MUGGLE_SERVER_ARGS: readonly string[] = ["serve"];

/** Environment variable that moves Mistral Vibe's home directory. */
export const VIBE_HOME_ENV_VAR = "VIBE_HOME";

/** Mistral Vibe's home below the user's home directory when `VIBE_HOME` is unset. */
export const VIBE_HOME_DEFAULT_SEGMENTS: readonly string[] = [".vibe"];

/** Environment variable that moves xAI Grok Build's home directory. */
export const GROK_HOME_ENV_VAR = "GROK_HOME";

/** Grok Build's home below the user's home directory when `GROK_HOME` is unset. */
export const GROK_HOME_DEFAULT_SEGMENTS: readonly string[] = [".grok"];

/** Delimiters that open and close a TOML multi-line string: basic, then literal. */
export const TOML_MULTILINE_STRING_DELIMITERS: readonly string[] = ["\"\"\"", "'''"];

/** Why Works left a JSON config it cannot parse untouched. */
export const UNPARSEABLE_JSON_CONFIG_DETAIL = "not plain JSON (comments or a syntax error); left untouched — add the entry from `muggle host print`";

/** Why Works left a TOML config it cannot parse untouched. */
export const UNPARSEABLE_TOML_CONFIG_DETAIL = "not valid TOML; left untouched — add the table from `muggle host print`";

/** Why Works left a TOML config untouched whose servers are not separate `[[tables]]` it can edit one by one. */
export const UNEDITABLE_TOML_SERVERS_DETAIL = "servers are not separate [[tables]] (an inline array or a non-table value); left untouched — add the table from `muggle host print`";

/** Why Works left a TOML config untouched whose `muggle` server is not its own `[servers.muggle]` table. */
export const UNEDITABLE_KEYED_TOML_SERVERS_DETAIL = "servers are not separate [servers.<name>] tables (an inline table, dotted keys or a non-table value); left untouched — add the table from `muggle host print`";

/**
 * Every harness Works installs into, once. The installer, host detection, the guardrail runtime and
 * the client support docs read this list; no other list of harnesses exists.
 */
export const HOST_CATALOG: readonly IHostCatalogEntry[] = [
  {
    id: HostId.ClaudeCode,
    displayName: "Claude Code",
    detectionBase: HostConfigBase.Home,
    detectionSegments: [".claude"],
    toolsDelivery: ToolsDelivery.Plugin,
    knowledgeDelivery: KnowledgeDelivery.NativeSkills,
    guardrailDelivery: GuardrailDelivery.BlockingHooks,
    followUpDispatch: FollowUpDispatch.Headless,
    pluginInstallHint: "/plugin marketplace add multiplex-ai/muggle-ai-works, then /plugin install muggleai@muggle-works",
  },
  {
    id: HostId.Codex,
    displayName: "OpenAI Codex",
    detectionBase: HostConfigBase.Home,
    detectionSegments: [".codex"],
    toolsDelivery: ToolsDelivery.Plugin,
    knowledgeDelivery: KnowledgeDelivery.NativeSkills,
    guardrailDelivery: GuardrailDelivery.BlockingHooks,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
    pluginInstallHint: "codex plugin marketplace add multiplex-ai/muggle-ai-works, then codex plugin add muggle@muggle-works",
  },
  {
    id: HostId.Cursor,
    displayName: "Cursor",
    detectionBase: HostConfigBase.Home,
    detectionSegments: [".cursor"],
    toolsDelivery: ToolsDelivery.ConfigFile,
    configFile: {
      base: HostConfigBase.Home,
      relativeSegments: [".cursor", "mcp.json"],
      format: ConfigFormat.Json,
      serversKey: "mcpServers",
      entryShape: ServerEntryShape.CommandArgs,
    },
    knowledgeDelivery: KnowledgeDelivery.NativeSkills,
    guardrailDelivery: GuardrailDelivery.AdvisoryHooks,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
  },
  {
    id: HostId.GeminiCli,
    displayName: "Google Gemini CLI",
    detectionBase: HostConfigBase.Home,
    detectionSegments: [".gemini"],
    toolsDelivery: ToolsDelivery.ConfigFile,
    configFile: {
      base: HostConfigBase.Home,
      relativeSegments: [".gemini", "settings.json"],
      format: ConfigFormat.Json,
      serversKey: "mcpServers",
      entryShape: ServerEntryShape.CommandArgs,
    },
    knowledgeDelivery: KnowledgeDelivery.ServedSkills,
    guardrailDelivery: GuardrailDelivery.HostIndependent,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
  },
  {
    id: HostId.Windsurf,
    displayName: "Windsurf",
    detectionBase: HostConfigBase.Home,
    detectionSegments: [".codeium", "windsurf"],
    toolsDelivery: ToolsDelivery.ConfigFile,
    configFile: {
      base: HostConfigBase.Home,
      relativeSegments: [".codeium", "windsurf", "mcp_config.json"],
      format: ConfigFormat.Json,
      serversKey: "mcpServers",
      entryShape: ServerEntryShape.CommandArgs,
    },
    knowledgeDelivery: KnowledgeDelivery.ServedSkills,
    guardrailDelivery: GuardrailDelivery.HostIndependent,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
  },
  {
    id: HostId.VsCode,
    displayName: "GitHub Copilot in VS Code",
    detectionBase: HostConfigBase.VsCodeUser,
    detectionSegments: [],
    toolsDelivery: ToolsDelivery.ConfigFile,
    configFile: {
      base: HostConfigBase.VsCodeUser,
      relativeSegments: ["mcp.json"],
      format: ConfigFormat.Json,
      serversKey: "servers",
      entryShape: ServerEntryShape.TypedStdio,
    },
    knowledgeDelivery: KnowledgeDelivery.ServedSkills,
    guardrailDelivery: GuardrailDelivery.HostIndependent,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
  },
  {
    id: HostId.CopilotCli,
    displayName: "GitHub Copilot CLI",
    detectionBase: HostConfigBase.Home,
    detectionSegments: [".copilot"],
    toolsDelivery: ToolsDelivery.ConfigFile,
    configFile: {
      base: HostConfigBase.Home,
      relativeSegments: [".copilot", "mcp-config.json"],
      format: ConfigFormat.Json,
      serversKey: "mcpServers",
      entryShape: ServerEntryShape.TypedLocalWithTools,
    },
    knowledgeDelivery: KnowledgeDelivery.ServedSkills,
    guardrailDelivery: GuardrailDelivery.HostIndependent,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
  },
  {
    id: HostId.Kiro,
    displayName: "Kiro",
    detectionBase: HostConfigBase.Home,
    detectionSegments: [".kiro"],
    toolsDelivery: ToolsDelivery.ConfigFile,
    configFile: {
      base: HostConfigBase.Home,
      relativeSegments: [".kiro", "settings", "mcp.json"],
      format: ConfigFormat.Json,
      serversKey: "mcpServers",
      entryShape: ServerEntryShape.CommandArgs,
    },
    knowledgeDelivery: KnowledgeDelivery.ServedSkills,
    guardrailDelivery: GuardrailDelivery.HostIndependent,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
  },
  {
    id: HostId.Junie,
    displayName: "JetBrains Junie",
    detectionBase: HostConfigBase.Home,
    detectionSegments: [".junie"],
    toolsDelivery: ToolsDelivery.ConfigFile,
    configFile: {
      base: HostConfigBase.Home,
      relativeSegments: [".junie", "mcp", "mcp.json"],
      format: ConfigFormat.Json,
      serversKey: "mcpServers",
      entryShape: ServerEntryShape.CommandArgs,
    },
    knowledgeDelivery: KnowledgeDelivery.ServedSkills,
    guardrailDelivery: GuardrailDelivery.HostIndependent,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
  },
  {
    id: HostId.Factory,
    displayName: "Factory Droid",
    detectionBase: HostConfigBase.Home,
    detectionSegments: [".factory"],
    toolsDelivery: ToolsDelivery.ConfigFile,
    configFile: {
      base: HostConfigBase.Home,
      relativeSegments: [".factory", "mcp.json"],
      format: ConfigFormat.Json,
      serversKey: "mcpServers",
      entryShape: ServerEntryShape.TypedStdio,
    },
    knowledgeDelivery: KnowledgeDelivery.ServedSkills,
    guardrailDelivery: GuardrailDelivery.HostIndependent,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
  },
  {
    id: HostId.Augment,
    displayName: "Augment (Auggie)",
    detectionBase: HostConfigBase.Home,
    detectionSegments: [".augment"],
    toolsDelivery: ToolsDelivery.ConfigFile,
    configFile: {
      base: HostConfigBase.Home,
      relativeSegments: [".augment", "settings.json"],
      format: ConfigFormat.Json,
      serversKey: "mcpServers",
      entryShape: ServerEntryShape.CommandArgs,
    },
    knowledgeDelivery: KnowledgeDelivery.ServedSkills,
    guardrailDelivery: GuardrailDelivery.HostIndependent,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
  },
  {
    id: HostId.OpenCode,
    displayName: "OpenCode",
    detectionBase: HostConfigBase.XdgConfig,
    detectionSegments: ["opencode"],
    toolsDelivery: ToolsDelivery.ConfigFile,
    configFile: {
      base: HostConfigBase.XdgConfig,
      relativeSegments: ["opencode", "opencode.json"],
      format: ConfigFormat.Json,
      serversKey: "mcp",
      entryShape: ServerEntryShape.CommandArray,
    },
    knowledgeDelivery: KnowledgeDelivery.ServedSkills,
    guardrailDelivery: GuardrailDelivery.HostIndependent,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
  },
  {
    id: HostId.Cline,
    displayName: "Cline",
    detectionBase: HostConfigBase.VsCodeUser,
    detectionSegments: ["globalStorage", "saoudrizwan.claude-dev"],
    toolsDelivery: ToolsDelivery.ConfigFile,
    configFile: {
      base: HostConfigBase.VsCodeUser,
      relativeSegments: ["globalStorage", "saoudrizwan.claude-dev", "settings", "cline_mcp_settings.json"],
      format: ConfigFormat.Json,
      serversKey: "mcpServers",
      entryShape: ServerEntryShape.CommandArgs,
    },
    knowledgeDelivery: KnowledgeDelivery.ServedSkills,
    guardrailDelivery: GuardrailDelivery.HostIndependent,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
  },
  {
    id: HostId.ClaudeDesktop,
    displayName: "Claude Desktop",
    detectionBase: HostConfigBase.AppData,
    detectionSegments: ["Claude"],
    toolsDelivery: ToolsDelivery.ConfigFile,
    configFile: {
      base: HostConfigBase.AppData,
      relativeSegments: ["Claude", "claude_desktop_config.json"],
      format: ConfigFormat.Json,
      serversKey: "mcpServers",
      entryShape: ServerEntryShape.CommandArgs,
    },
    knowledgeDelivery: KnowledgeDelivery.ServedSkills,
    guardrailDelivery: GuardrailDelivery.HostIndependent,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
  },
  {
    id: HostId.QwenCode,
    displayName: "Alibaba Qwen Code",
    detectionBase: HostConfigBase.Home,
    detectionSegments: [".qwen"],
    toolsDelivery: ToolsDelivery.ConfigFile,
    configFile: {
      base: HostConfigBase.Home,
      relativeSegments: [".qwen", "settings.json"],
      format: ConfigFormat.Json,
      serversKey: "mcpServers",
      entryShape: ServerEntryShape.CommandArgs,
    },
    knowledgeDelivery: KnowledgeDelivery.ServedSkills,
    guardrailDelivery: GuardrailDelivery.HostIndependent,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
  },
  {
    id: HostId.KimiCode,
    displayName: "Moonshot Kimi Code CLI",
    detectionBase: HostConfigBase.Home,
    detectionSegments: [".kimi-code"],
    toolsDelivery: ToolsDelivery.ConfigFile,
    configFile: {
      base: HostConfigBase.Home,
      relativeSegments: [".kimi-code", "mcp.json"],
      format: ConfigFormat.Json,
      serversKey: "mcpServers",
      entryShape: ServerEntryShape.CommandArgs,
    },
    knowledgeDelivery: KnowledgeDelivery.ServedSkills,
    guardrailDelivery: GuardrailDelivery.HostIndependent,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
  },
  {
    id: HostId.Codewhale,
    displayName: "Codewhale (DeepSeek)",
    detectionBase: HostConfigBase.Home,
    detectionSegments: [".codewhale"],
    toolsDelivery: ToolsDelivery.ConfigFile,
    configFile: {
      base: HostConfigBase.Home,
      relativeSegments: [".codewhale", "mcp.json"],
      format: ConfigFormat.Json,
      serversKey: "servers",
      entryShape: ServerEntryShape.CommandArgs,
    },
    knowledgeDelivery: KnowledgeDelivery.ServedSkills,
    guardrailDelivery: GuardrailDelivery.HostIndependent,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
  },
  {
    id: HostId.MistralVibe,
    displayName: "Mistral Vibe",
    detectionBase: HostConfigBase.VibeHome,
    detectionSegments: [],
    toolsDelivery: ToolsDelivery.ConfigFile,
    configFile: {
      base: HostConfigBase.VibeHome,
      relativeSegments: ["config.toml"],
      format: ConfigFormat.Toml,
      serversKey: "mcp_servers",
      entryShape: ServerEntryShape.NamedStdioTable,
    },
    knowledgeDelivery: KnowledgeDelivery.ServedSkills,
    guardrailDelivery: GuardrailDelivery.HostIndependent,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
  },
  {
    id: HostId.GrokBuild,
    displayName: "xAI Grok Build",
    detectionBase: HostConfigBase.GrokHome,
    detectionSegments: [],
    toolsDelivery: ToolsDelivery.ConfigFile,
    configFile: {
      base: HostConfigBase.GrokHome,
      relativeSegments: ["config.toml"],
      format: ConfigFormat.Toml,
      serversKey: "mcp_servers",
      entryShape: ServerEntryShape.CommandArgs,
    },
    knowledgeDelivery: KnowledgeDelivery.ServedSkills,
    guardrailDelivery: GuardrailDelivery.HostIndependent,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
  },
];
