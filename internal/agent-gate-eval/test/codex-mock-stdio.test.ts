import { mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { describe, expect, it } from "vitest";

import { mockMcpServerToml } from "../../skill-gate-eval/src/codex-mock-server.js";
import { codexAgentMockToolNames } from "../src/codex-harness.js";
import { AGENT_MOCK_STDIO_SERVER } from "../src/constants.js";
import { mergedMockToolSpecs } from "../src/tools/sequenced-mock-mcp.js";

const RUN_RESULT_LIST_TOOL = "muggle-local-run-result-list";
const TSX_CLI = createRequire(import.meta.url).resolve("tsx/cli");

async function withAgentMockServer<T>(run: (client: Client) => Promise<T>): Promise<T> {
  const fixturesPath = path.join(mkdtempSync(path.join(tmpdir(), "agent-mock-stdio-")), "fixtures.json");
  writeFileSync(fixturesPath, "{}");
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [TSX_CLI, AGENT_MOCK_STDIO_SERVER, fixturesPath],
  });
  const client = new Client({ name: "agent-mock-stdio-test", version: "0.0.0" });
  await client.connect(transport);
  try {
    return await run(client);
  } finally {
    await client.close();
  }
}

describe("Codex rep mock tool surface", () => {
  it("launches this eval's stdio server, not the shared-only one", () => {
    const serverArgs = mockMcpServerToml("fixtures.json", AGENT_MOCK_STDIO_SERVER).find((line) => line.startsWith("args"));
    expect(serverArgs).toContain(JSON.stringify(AGENT_MOCK_STDIO_SERVER));
  });

  it("names every tool the agent SDK harness mounts, supplemental ones included", () => {
    const bareNames = [...codexAgentMockToolNames({}).values()];
    expect(bareNames).toEqual(mergedMockToolSpecs({}).map((spec) => spec.name));
    expect(codexAgentMockToolNames({}).get("mcp__muggle__muggle_local_run_result_list")).toBe(RUN_RESULT_LIST_TOOL);
  });

  it("serves the supplemental tools over stdio, so a Codex agent can list local runs", async () => {
    await withAgentMockServer(async (client) => {
      const served = (await client.listTools()).tools.map((servedTool) => servedTool.name);
      expect(served).toEqual(expect.arrayContaining(mergedMockToolSpecs({}).map((spec) => spec.name)));
      const listing = await client.callTool({ name: RUN_RESULT_LIST_TOOL, arguments: {} });
      expect(listing.isError).not.toBe(true);
    });
  }, 60_000);
});
