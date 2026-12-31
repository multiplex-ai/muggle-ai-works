/**
 * Serve command - starts the MCP server.
 */

import {
  getActiveRuntimeTarget,
  getConfig,
  getLocalQaTools,
  getLogger,
  getQaTools,
} from "../../packages/mcps/src/index.js";
import type { IMcpTool } from "../../packages/mcps/src/index.js";
import {
  EventName,
  hasShownDisclosure,
  markDisclosureShown,
  ServiceName,
  Surface,
  track,
} from "@muggleai/telemetry";
import { startClientTelemetry } from "../client-telemetry/start-client-telemetry.js";
import { buildEvalRecordingServerOptions, stubToolsForEvalRecording } from "../server/eval-recording/eval-recording.js";
import { createUnifiedMcpServer, registerTools, startStdioServer } from "../server/index.js";
import { createSkillGetTool } from "../server/skill-resources/skill-resources.js";
import { createTasteArtifactCheckTool } from "../taste-check/taste-check-tool.js";
import { resolveDisclosureCopy } from "./disclosure/disclosure-copy.js";
import {
  APPLICATIONINSIGHTS_CONNECTION_STRING,
  TELEMETRY_ENVIRONMENT_BY_RUNTIME_TARGET,
} from "./telemetry-environment-constants.js";

// Show the one-time first-run disclosure on stderr before any event fires.
// Honors the 2026-05-05 client telemetry design: stderr is the only safe
// channel for an MCP stdio server (stdout is reserved for protocol output,
// and a blocking modal would break MCP host integrations).
function showDisclosureIfNeeded(): void {
  try {
    if (hasShownDisclosure()) return;
    process.stderr.write(resolveDisclosureCopy() + "\n");
    markDisclosureShown();
  } catch {
    // Disclosure write must never break the host process.
  }
}

const logger = getLogger();

function startServeTelemetry (): void {
  try {
    showDisclosureIfNeeded();
    startClientTelemetry({
      serviceName: ServiceName.MuggleMcp,
      surface: Surface.McpLocal,
      connectionString: APPLICATIONINSIGHTS_CONNECTION_STRING,
      environment: TELEMETRY_ENVIRONMENT_BY_RUNTIME_TARGET[getActiveRuntimeTarget()],
    });
    track({ name: EventName.SystemStartup, props: { serviceName: ServiceName.MuggleMcp } });
  } catch (err) {
    logger.warn("Telemetry init skipped", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Options for the serve command.
 */
export interface IServeOptions {
  /** Only enable cloud E2E acceptance tools. */
  e2e?: boolean;
  /** Only enable local E2E acceptance tools. */
  local?: boolean;
  /** Use stdio transport. */
  stdio?: boolean;
  /** Eval recording: trace every request to this file and stub every tool but the skill lookup. */
  evalRecord?: string;
}

/**
 * Execute the serve command.
 * @param options - Command options.
 */
export async function serveCommand (options: IServeOptions): Promise<void> {
  const config = getConfig();

  // Determine which tool sets to enable
  const enableQa = options.local ? false : true;
  const enableLocal = options.e2e ? false : true;

  const evalTraceFilePath = options.evalRecord;
  // An eval recording reaches no cloud service, telemetry included, and runs no real tool.
  const prepareTools = (tools: IMcpTool[]): IMcpTool[] => (evalTraceFilePath ? stubToolsForEvalRecording(tools) : tools);

  logger.info("Starting Muggle MCP Server", {
    version: config.serverVersion,
    enableQa: enableQa,
    enableLocal: enableLocal,
    transport: "stdio",
    isEvalRecording: evalTraceFilePath !== undefined,
  });

  // Init client telemetry before any tool dispatch — no-op if not configured.
  if (!evalTraceFilePath) startServeTelemetry();

  try {
    // Register tools based on options
    if (enableQa) {
      const qaTools = prepareTools(getQaTools());
      registerTools(qaTools);
      logger.info("Registered cloud E2E acceptance tools", { count: qaTools.length });
    }

    if (enableLocal) {
      const localTools = prepareTools([...getLocalQaTools(), createTasteArtifactCheckTool()]);
      registerTools(localTools);
      logger.info("Registered local E2E acceptance tools", { count: localTools.length });
    }

    // Served in every mode: it is how a harness that loads no skill files reaches the workflows.
    registerTools(prepareTools([createSkillGetTool()]));

    // Create unified MCP server
    const mcpServer = createUnifiedMcpServer({
      enableQaTools: enableQa,
      enableLocalTools: enableLocal,
      ...(evalTraceFilePath ? buildEvalRecordingServerOptions(evalTraceFilePath) : {}),
    });

    // Start stdio server (MCP clients communicate via stdin/stdout)
    await startStdioServer(mcpServer);

    logger.info("MCP server started successfully");
  } catch (error) {
    logger.error("Failed to start MCP server", {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
    process.exit(1);
  }
}

