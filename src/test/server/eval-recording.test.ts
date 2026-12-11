import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { getLocalQaTools, getQaTools } from "../../../packages/mcps/src/index.js";
import type { IMcpTool } from "../../../packages/mcps/src/index.js";
import { EVAL_STUB_MESSAGE, EVAL_STUB_STATUS } from "../../server/eval-recording/constants.js";
import {
  buildEvalRecordingServerOptions,
  createTraceFileRecorder,
  stubToolsForEvalRecording,
} from "../../server/eval-recording/eval-recording.js";
import { RecordedRequestKind } from "../../server/eval-recording/types.js";
import type { IRecordedRequest } from "../../server/eval-recording/types.js";
import { clearTools, createUnifiedMcpServer, registerTools } from "../../server/mcp-server.js";
import type { IUnifiedMcpServerOptions } from "../../server/mcp-server.js";
import { SKILL_GET_TOOL_NAME } from "../../server/skill-resources/constants.js";
import { createSkillGetTool, readServedSkill } from "../../server/skill-resources/skill-resources.js";

const traceDirectories: string[] = [];

function createTracePath (): string {
  const traceDirectory = mkdtempSync(path.join(tmpdir(), "eval-recording-test-"));
  traceDirectories.push(traceDirectory);
  return path.join(traceDirectory, "nested", "trace.ndjson");
}

function readTrace (tracePath: string): IRecordedRequest[] {
  return readFileSync(tracePath, "utf-8").trim().split("\n").map((traceLine) => JSON.parse(traceLine) as IRecordedRequest);
}

function createRealHandlerTool (): IMcpTool & { execute: ReturnType<typeof vi.fn>; } {
  return {
    name: "muggle-remote-project-list",
    description: "List projects.",
    inputSchema: z.object({ page: z.number().optional() }),
    execute: vi.fn(() => Promise.resolve({ content: "real handler ran" })),
  };
}

async function connectClient (serverOptions: IUnifiedMcpServerOptions): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await createUnifiedMcpServer(serverOptions).connect(serverTransport);
  const client = new Client({ name: "eval-recording-test", version: "1.0.0" });
  await client.connect(clientTransport);
  return client;
}

function firstText (toolResult: Awaited<ReturnType<Client["callTool"]>>): string {
  return (toolResult.content as { type: string; text: string; }[])[0].text;
}

beforeEach(() => clearTools());

afterEach(() => {
  clearTools();
  traceDirectories.splice(0).forEach((traceDirectory) => rmSync(traceDirectory, { recursive: true, force: true }));
});

describe("stubToolsForEvalRecording", () => {
  it("answers with a stub naming the tool and never invokes the real handler", async () => {
    const realHandlerTool = createRealHandlerTool();
    const [stubbedTool] = stubToolsForEvalRecording([realHandlerTool]);

    const stubResult = await stubbedTool.execute({ input: { page: 1 }, correlationId: "c-1" });

    expect(realHandlerTool.execute).not.toHaveBeenCalled();
    expect(JSON.parse(stubResult.content)).toEqual({ status: EVAL_STUB_STATUS, tool: "muggle-remote-project-list", message: EVAL_STUB_MESSAGE });
    expect(stubResult.isError).toBeUndefined();
  });

  it("keeps each tool's name, description and input schema, and the skill lookup untouched", () => {
    const skillGetTool = createSkillGetTool();
    const realHandlerTool = createRealHandlerTool();
    const [stubbedTool, servedSkillGetTool] = stubToolsForEvalRecording([realHandlerTool, skillGetTool]);

    expect(stubbedTool).toMatchObject({ name: realHandlerTool.name, description: realHandlerTool.description });
    expect(stubbedTool.inputSchema).toBe(realHandlerTool.inputSchema);
    expect(servedSkillGetTool).toBe(skillGetTool);
  });
});

describe("createTraceFileRecorder", () => {
  it("appends one stamped NDJSON line per request, creating the trace directory", () => {
    const tracePath = createTracePath();
    const recordServedRequest = createTraceFileRecorder(tracePath);

    recordServedRequest({ kind: RecordedRequestKind.ToolCall, name: "muggle-remote-auth-status", arguments: {} });
    recordServedRequest({ kind: RecordedRequestKind.ResourceRead, uri: "muggle://skills/muggle-test", arguments: {} });

    const traceLines = readTrace(tracePath);
    expect(traceLines.map((traceLine) => traceLine.kind)).toEqual([RecordedRequestKind.ToolCall, RecordedRequestKind.ResourceRead]);
    expect(traceLines.every((traceLine) => !Number.isNaN(Date.parse(traceLine.at)))).toBe(true);
  });
});

describe("eval recording server", () => {
  it("traces prompts/get, resources/read and tools/call, stubs tools and serves the real skill", async () => {
    const tracePath = createTracePath();
    const realHandlerTool = createRealHandlerTool();
    registerTools(stubToolsForEvalRecording([realHandlerTool, createSkillGetTool()]));
    const client = await connectClient({ enableQaTools: true, enableLocalTools: true, ...buildEvalRecordingServerOptions(tracePath) });

    await client.getPrompt({ name: "muggle-test" });
    await client.readResource({ uri: "muggle://skills/muggle-test" });
    const stubbedResult = await client.callTool({ name: "muggle-remote-project-list", arguments: { page: 2 } });
    const skillResult = await client.callTool({ name: SKILL_GET_TOOL_NAME, arguments: { name: "muggle-test" } });

    expect(realHandlerTool.execute).not.toHaveBeenCalled();
    expect(JSON.parse(firstText(stubbedResult))).toMatchObject({ status: EVAL_STUB_STATUS, tool: "muggle-remote-project-list" });
    expect(firstText(skillResult)).toBe(readServedSkill("muggle-test")?.text);
    expect(readTrace(tracePath).map(({ at: _at, ...servedRequest }) => servedRequest)).toEqual([
      { kind: RecordedRequestKind.PromptGet, name: "muggle-test", arguments: {} },
      { kind: RecordedRequestKind.ResourceRead, uri: "muggle://skills/muggle-test", arguments: {} },
      { kind: RecordedRequestKind.ToolCall, name: "muggle-remote-project-list", arguments: { page: 2 } },
      { kind: RecordedRequestKind.ToolCall, name: SKILL_GET_TOOL_NAME, arguments: { name: "muggle-test" } },
    ]);
    await client.close();
  });

  it("lists the same tool names and input schemas as the normal server", async () => {
    const shippedTools = [...getQaTools(), ...getLocalQaTools(), createSkillGetTool()];
    registerTools(shippedTools);
    const normalClient = await connectClient({ enableQaTools: true, enableLocalTools: true });
    const normalTools = (await normalClient.listTools()).tools;
    await normalClient.close();

    clearTools();
    registerTools(stubToolsForEvalRecording(shippedTools));
    const recordingClient = await connectClient({ enableQaTools: true, enableLocalTools: true, ...buildEvalRecordingServerOptions(createTracePath()) });
    const recordedTools = (await recordingClient.listTools()).tools;
    await recordingClient.close();

    expect(recordedTools.length).toBeGreaterThan(100);
    expect(recordedTools.map((tool) => [tool.name, tool.inputSchema])).toEqual(normalTools.map((tool) => [tool.name, tool.inputSchema]));
  });
});
