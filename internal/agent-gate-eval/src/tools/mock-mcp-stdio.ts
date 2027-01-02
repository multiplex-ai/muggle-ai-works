/**
 * This eval's mock muggle MCP server as a stdio process, for Codex reps.
 *
 * It serves the same tools the agent SDK harness mounts — the shared set plus
 * this eval's supplemental ones, sequenced slots resolved per call — so a
 * scenario sees one tool surface under either host.
 *
 * Usage: tsx internal/agent-gate-eval/src/tools/mock-mcp-stdio.ts <fixtures.json>
 */

import * as fs from "node:fs";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { MOCK_STDIO_SERVER_NAME } from "../../../skill-gate-eval/src/constants.js";
import { jsonResult } from "../../../skill-gate-eval/src/mock-tools.js";
import type { Fixtures } from "../../../skill-gate-eval/src/types.js";
import { sequencedMockToolSpecs } from "./sequenced-mock-mcp.js";
import { codexHostTools } from "./codex-host.js";
import type { CodexHostFixture } from "../types.js";

/** Serve this eval's mock tools for these fixtures on stdin/stdout until the host closes the pipe. */
export async function serveAgentMockToolsOverStdio(fixtures: Fixtures, host?: CodexHostFixture): Promise<void> {
  const server = new McpServer({ name: MOCK_STDIO_SERVER_NAME, version: "0.0.0-eval" });
  for (const spec of sequencedMockToolSpecs(fixtures)) {
    server.registerTool(
      spec.name,
      { description: spec.description, inputSchema: spec.shape },
      async (input: Record<string, unknown>) => jsonResult(spec.reply(input)),
    );
  }
  for (const spec of host ? codexHostTools(host) : []) {
    server.registerTool(
      spec.name,
      { description: spec.description, inputSchema: spec.shape },
      async (input: Record<string, unknown>) => ({ content: [{ type: "text" as const, text: spec.reply(input) }] }),
    );
  }
  await server.connect(new StdioServerTransport());
}

const fixturesPath = process.argv[2];
if (!fixturesPath) {
  process.stderr.write("usage: mock-mcp-stdio.ts <fixtures.json>\n");
  process.exit(2);
}
const hostPath = `${fixturesPath}.host`;
await serveAgentMockToolsOverStdio(
  JSON.parse(fs.readFileSync(fixturesPath, "utf8")) as Fixtures,
  fs.existsSync(hostPath) ? JSON.parse(fs.readFileSync(hostPath, "utf8")) as CodexHostFixture : undefined,
);
