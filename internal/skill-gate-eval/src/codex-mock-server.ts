/** The mock muggle tools a Codex gate run is served, as Codex's config and tool names see them. */

import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { tomlString } from "../../harness-evals/src/drivers/codex/codex-cli.js";
import { MOCK_STDIO_SERVER_NAME, MOCK_TOOL_PREFIX } from "./constants.js";
import { mockToolSpecs } from "./mock-tools.js";
import type { Fixtures } from "./types.js";

const MOCK_STDIO_SERVER = fileURLToPath(new URL("./mock-mcp-stdio.ts", import.meta.url));
const TSX_CLI = createRequire(import.meta.url).resolve("tsx/cli");

/**
 * The `[mcp_servers.muggle]` table serving the mock tools for one fixtures
 * file over stdio. Required, so its tools are offered from the first request
 * — as the agent SDK's in-process mount is — and approved, so `codex exec`
 * runs them without a prompt no one can answer.
 *
 * @param serverScript the stdio server to launch; another eval passes its own
 *   when it serves more tools than this package's shared set.
 */
export function mockMcpServerToml(fixturesPath: string, serverScript: string = MOCK_STDIO_SERVER): string[] {
  return [
    `[mcp_servers.${MOCK_STDIO_SERVER_NAME}]`,
    `command = ${tomlString(process.execPath)}`,
    `args = [${[TSX_CLI, serverScript, fixturesPath].map(tomlString).join(", ")}]`,
    "required = true",
    "startup_timeout_sec = 60",
    `default_tools_approval_mode = "approve"`,
  ];
}

/**
 * The bare mock tool name for each name Codex gives the model, over the tools a server serves.
 *
 * Output shape: `Map { "mcp__muggle__muggle_local_execute_replay" => "muggle-local-execute-replay" }`
 */
export function mockToolNamesByCodexNameOf(servedTools: readonly { name: string }[]): Map<string, string> {
  return new Map(
    servedTools.map((spec) => [`${MOCK_TOOL_PREFIX}${spec.name.replace(/[^A-Za-z0-9_]/g, "_")}`, spec.name]),
  );
}

/** The bare mock tool name (`muggle-local-execute-test-generation`) for each name Codex gives the model. */
export function mockToolNamesByCodexName(fixtures: Fixtures): Map<string, string> {
  return mockToolNamesByCodexNameOf(mockToolSpecs(fixtures));
}
