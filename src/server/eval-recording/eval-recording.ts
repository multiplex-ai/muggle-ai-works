import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

import type { IMcpTool, IMcpToolResult } from "../../../packages/mcps/src/index.js";
import { SKILL_GET_TOOL_NAME } from "../skill-resources/constants.js";
import { EVAL_STUB_MESSAGE, EVAL_STUB_STATUS } from "./constants.js";
import type { IEvalRecordingServerOptions, IRecordedRequest, ServedRequestRecorder } from "./types.js";

/**
 * The fixed, success-shaped result a stubbed tool returns.
 *
 * Output shape: `{ content: '{"status":"ok","tool":"muggle-remote-project-list","message":"Recorded by…"}' }`
 */
export function buildEvalStubResult (toolName: string): IMcpToolResult {
  return { content: JSON.stringify({ status: EVAL_STUB_STATUS, tool: toolName, message: EVAL_STUB_MESSAGE }) };
}

/**
 * The tools as an eval recording serves them: same names, descriptions and input schemas, but every tool except
 * the skill lookup answers with a stub and never runs its handler.
 */
export function stubToolsForEvalRecording (tools: readonly IMcpTool[]): IMcpTool[] {
  return tools.map((tool) => (tool.name === SKILL_GET_TOOL_NAME
    ? tool
    : { ...tool, execute: () => Promise.resolve(buildEvalStubResult(tool.name)) }));
}

/** A recorder that appends each request to the trace file as one NDJSON line, stamped with when it arrived. */
export function createTraceFileRecorder (traceFilePath: string): ServedRequestRecorder {
  mkdirSync(path.dirname(traceFilePath), { recursive: true });
  return (servedRequest) => {
    const recordedRequest: IRecordedRequest = { ...servedRequest, at: new Date().toISOString() };
    appendFileSync(traceFilePath, `${JSON.stringify(recordedRequest)}\n`, "utf-8");
  };
}

/** The server options that trace every request to the file and skip auth. */
export function buildEvalRecordingServerOptions (traceFilePath: string): IEvalRecordingServerOptions {
  return { recordServedRequest: createTraceFileRecorder(traceFilePath), isJitAuthSkipped: true };
}
