import { describe, expect, it } from "vitest";

import { MUGGLE_SERVER_NAME } from "../../../packages/mcps/src/shared/hosts/constants.js";
import { GEMINI_CLI_DRIVER } from "../src/drivers/gemini-cli/constants.js";
import { buildGeminiHeadlessCommandLine, extractGeminiFinalMessage, renderGeminiTrustedFolders } from "../src/drivers/gemini-cli/gemini-cli-session.js";
import { findListedServers } from "../src/install/config-servers.js";

const streamLines = (streamEvents: readonly object[]): string => streamEvents.map((streamEvent) => JSON.stringify(streamEvent)).join("\n");

describe("buildGeminiHeadlessCommandLine", () => {
  it("runs the prompt headless with stream-json output and every tool approved", () => {
    expect(buildGeminiHeadlessCommandLine("test my changes")).toEqual({
      executable: "gemini",
      args: ["-p", "test my changes", "-o", "stream-json", "--approval-mode=yolo"],
    });
  });
});

describe("extractGeminiFinalMessage", () => {
  it.each([
    [
      "joins the assistant deltas after the last tool event",
      [
        { type: "init", session_id: "s-1" },
        { type: "message", role: "user", content: "test it" },
        { type: "message", role: "assistant", content: "Checking auth.", delta: true },
        { type: "tool_use", tool_name: "muggle-remote-auth-status", tool_id: "t-1", parameters: {} },
        { type: "tool_result", tool_id: "t-1", status: "success", output: "ok" },
        { type: "message", role: "assistant", content: "Which local URL ", delta: true },
        { type: "message", role: "assistant", content: "should I test?", delta: true },
        { type: "result", status: "success" },
      ],
      "Which local URL should I test?",
    ],
    ["returns empty text when the agent ended on a tool call", [{ type: "tool_use", tool_name: "x" }], ""],
  ])("%s", (_label, streamEvents, expectedMessage) => {
    expect(extractGeminiFinalMessage(`${streamLines(streamEvents)}\nnot json\n`)).toBe(expectedMessage);
  });
});

describe("renderGeminiTrustedFolders", () => {
  it("trusts exactly the workspace", () => {
    expect(JSON.parse(renderGeminiTrustedFolders("/tmp/home/workspace"))).toEqual({ "/tmp/home/workspace": "TRUST_FOLDER" });
  });
});

describe("GEMINI_CLI_DRIVER load probe", () => {
  const pattern = GEMINI_CLI_DRIVER.load!.connectedServerPattern;

  it.each([
    ["a connected server", "✓ muggle: /usr/bin/node /repo/bin/muggle.js serve --eval-record /tmp/t.ndjson (stdio) - Connected", [MUGGLE_SERVER_NAME]],
    ["a server in an untrusted folder", "○ muggle: /usr/bin/node /repo/bin/muggle.js serve (stdio) - Disabled", []],
    ["a server that failed to start", "✗ muggle: /usr/bin/node /repo/bin/muggle.js serve (stdio) - Disconnected", []],
    ["another server connected", "✓ muggle-ai-works: node x (stdio) - Connected", []],
  ])("reads %s", (_label, listingLine, expectedServers) => {
    expect(findListedServers(listingLine, [MUGGLE_SERVER_NAME], pattern)).toEqual(expectedServers);
  });
});
