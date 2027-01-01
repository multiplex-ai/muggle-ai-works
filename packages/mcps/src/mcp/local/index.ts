/**
 * Local E2E acceptance module for the unified MCP package.
 *
 * This module provides minimal local testing capabilities:
 * - Status and session management
 * - Test execution (generation and replay) using cloud test cases
 * - Run result viewing
 * - Test script viewing
 * - Publishing to cloud
 *
 * All entity management (projects, use cases, test cases, secrets) happens
 * via muggle-remote-* cloud tools. Local tools only handle execution and results.
 */

import type { HostFormRequester, IMcpTool, ToolProgressReporter } from "../../shared/types.js";

import { allLocalQaTools } from "../tools/local/index.js";
import {
  GMAIL_GRANT_ACCESS_TOKEN_TOOL_NAME,
  SECRET_SAFE_LIST_TOOL_NAME,
  SECRET_SAFE_REMOVE_TOOL_NAME,
} from "../tools/local/tool-name-constants.js";

// Re-export types
export * from "./types/index.js";

// Re-export contracts
export * from "./contracts/index.js";

// Re-export services
export * from "./services/index.js";

export { StudioJobPriorityEnum } from "../../shared/queue-priority/queue-priority-types.js";

// Re-export tools
export * from "../tools/local/index.js";

/**
 * Get all local E2E acceptance tools as IMcpTool instances for registration.
 *
 * Maps the ILocalMcpTool interface to the generic IMcpTool interface
 * used by the unified MCP server.
 *
 * @returns Array of MCP tool definitions.
 */
export function getLocalQaTools(): IMcpTool[] {
  return allLocalQaTools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    requiresAuth: !isLocalOnlyTool(tool.name),
    isStructuredContentForwarded: tool.isStructuredContentForwarded,
    execute: async (params: {
      input: unknown;
      correlationId: string;
      reportProgress?: ToolProgressReporter;
      requestHostForm?: HostFormRequester;
    }) => {
      const toolResult = await tool.execute({
        input: params.input,
        correlationId: params.correlationId,
        reportProgress: params.reportProgress,
        requestHostForm: params.requestHostForm,
      });
      return {
        content: toolResult.content,
        isError: toolResult.isError,
        data: toolResult.data,
      };
    },
  }));
}

/**
 * Check if a tool is local-only (doesn't require cloud auth).
 *
 * Status and session tools don't need authentication.
 * Execution and publishing tools require auth (handled internally).
 */
function isLocalOnlyTool(toolName: string): boolean {
  const localOnlyTools = [
    // Status and session tools (no auth needed)
    "muggle_check_status",
    "muggle_list_sessions",
    // Run result and test script viewing (local storage only)
    "muggle_run_result_list",
    "muggle_run_result_get",
    "muggle_test_script_list",
    "muggle_test_script_get",
    // Client telemetry — purely local, no backend call
    "muggle-local-telemetry-skill-emit",
    "muggle-local-telemetry-event-emit",
    // Reads only local install and run state, so context shows before sign-in
    "muggle-local-bug-report-context-get",
    // The local safe lives on this machine only
    SECRET_SAFE_LIST_TOOL_NAME,
    SECRET_SAFE_REMOVE_TOOL_NAME,
    // Works-local Gmail grant: mints from an on-disk grant, no Muggle cloud auth
    GMAIL_GRANT_ACCESS_TOKEN_TOOL_NAME,
  ];

  return localOnlyTools.includes(toolName);
}
