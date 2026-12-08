import {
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
      serversKey: "mcpServers",
      entryShape: ServerEntryShape.CommandArgs,
    },
    knowledgeDelivery: KnowledgeDelivery.ServedSkills,
    guardrailDelivery: GuardrailDelivery.HostIndependent,
    followUpDispatch: FollowUpDispatch.NotifyToResume,
  },
];
