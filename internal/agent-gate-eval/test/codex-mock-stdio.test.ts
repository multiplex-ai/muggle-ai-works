import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
import type { CodexHostFixture } from "../src/types.js";
import { readCodexFiles } from "../src/tools/codex-host.js";
import { createRunSandbox, removeRunSandbox } from "../src/sandbox/sandbox.js";

const RUN_RESULT_LIST_TOOL = "muggle-local-run-result-list";
const TSX_CLI = createRequire(import.meta.url).resolve("tsx/cli");

async function withAgentMockServer<T>(run: (client: Client) => Promise<T>, host?: CodexHostFixture): Promise<T> {
  const fixturesPath = path.join(mkdtempSync(path.join(tmpdir(), "agent-mock-stdio-")), "fixtures.json");
  writeFileSync(fixturesPath, host ? JSON.stringify({ tasteSignals: [] }) : "{}");
  if (host) writeFileSync(`${fixturesPath}.host`, JSON.stringify(host));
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
    rmSync(path.dirname(fixturesPath), { recursive: true, force: true });
  }
}

describe("Codex rep mock tool surface", () => {
  it("serves orchestration and taste tools with virtual writes isolated to the current run", async () => {
    const sandbox = createRunSandbox();
    const scriptedPath = path.join(sandbox.root, "scripted.json");
    writeFileSync(scriptedPath, JSON.stringify({ files: {} }));
    const host = { sandbox, scriptedPath, toolResponses: { Agent: [{ argContains: "draft", sequence: ["one", "two"] }] } };
    try {
      await withAgentMockServer(async (client) => {
        const invoke = (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args });
        const listing = await invoke("muggle-local-taste-signal-list", { isNewOnly: true });
        expect(listing.isError).not.toBe(true);
        const agent = { description: "draft", prompt: "draft", model: "sonnet" };
        expect((await invoke("Agent", agent)).content).toEqual([{ type: "text", text: "one" }]);
        expect((await invoke("Agent", agent)).content).toEqual([{ type: "text", text: "two" }]);
        const file = { file_path: "~/report.md" };
        expect((await invoke("Write", { ...file, content: "unverified" })).isError).not.toBe(true);
        expect((await invoke("Edit", { ...file, old_string: "unverified", new_string: "verified" })).isError).not.toBe(true);
        expect((await invoke("Read", file)).content).toEqual([{ type: "text", text: "verified" }]);
        expect((await invoke("Write", { file_path: "../../outside", content: "x" })).isError).toBe(true);
        const target = path.join(sandbox.home, "report.md");
        expect(existsSync(target)).toBe(false);
        expect(readCodexFiles(scriptedPath)[target]).toBe("verified");
      }, host);
    } finally {
      removeRunSandbox(sandbox);
    }
  }, 60_000);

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
