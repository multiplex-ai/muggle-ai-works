import { describe, expect, it } from "vitest";
import { readClaudeCodeSession } from "../../session-hub/neutral-form/claude-code-reader.js";
import { readCodexSession } from "../../session-hub/neutral-form/codex-reader.js";
import { parseJsonl } from "../../session-hub/neutral-form/jsonl.js";
import { readHarnessSession } from "../../session-hub/neutral-form/read-session.js";
import { HarnessKind, OmittedKind, TurnRole } from "../../session-hub/types.js";
import { readSessionHubFixture, SYNTHETIC_SECRETS } from "./fixtures.js";

const claudeEntries = () => parseJsonl(readSessionHubFixture("claude-code-session.jsonl"));
const codexEntries = () => parseJsonl(readSessionHubFixture("codex-rollout.jsonl"));

describe("readClaudeCodeSession", () => {
  it("reads the newest leaf's path to the root as alternating turns, with the tool call and its result in the assistant turn", () => {
    const session = readClaudeCodeSession(claudeEntries(), "fallback");

    expect(session.turns.map((turn) => [turn.role, turn.text])).toEqual([
      [TurnRole.User, "Remember the code word HERON-19 and the number 3. Reply OK."],
      [TurnRole.Assistant, "OK"],
      [TurnRole.User, "List the files in the repo."],
      [TurnRole.Assistant, '[tool call Bash: {"command":"ls"}]\n[tool result: README.md\nsrc]\nThe repo holds README.md and src.'],
      [TurnRole.User, "What was the code word?"],
      [TurnRole.Assistant, "HERON-19, with the number 3."],
    ]);
    expect(session.turns[3]!.toolCallCount).toBe(1);
  });

  it("counts reasoning, the sub-agent run, the attachment, the image, the abandoned branch and the meta line without carrying them", () => {
    const { header } = readClaudeCodeSession(claudeEntries(), "fallback");

    expect(header.omitted).toEqual({
      [OmittedKind.Reasoning]: 1,
      [OmittedKind.SubAgentRun]: 1,
      [OmittedKind.Attachment]: 1,
      [OmittedKind.Image]: 1,
      [OmittedKind.AbandonedBranch]: 1,
      [OmittedKind.HarnessContext]: 1,
    });
  });

  it("takes the session id, working folder, branch, model, title and times from the lines", () => {
    const { header } = readClaudeCodeSession(claudeEntries(), "fallback");

    expect(header).toMatchObject({
      harness: HarnessKind.ClaudeCode,
      nativeSessionId: "0b6f3c2e-1d4a-4c8e-9f21-7a5b3c9d1e01",
      title: "Remember the code word HERON-19 and the number 3. Reply OK.",
      model: "claude-sample-model",
      startedAt: "2027-01-01T10:00:00.000Z",
      updatedAt: "2027-01-01T10:02:05.000Z",
      project: { cwd: "C:\\work\\sample-repo", branch: "feature/sample", repositoryUrl: null, lastCommit: null },
      parentArchiveSessionId: null,
    });
  });

  it("stops at a parent loop instead of walking forever", () => {
    const looped = [
      { line: "", record: { type: "user", uuid: "a", parentUuid: "b", message: { role: "user", content: "first" } } },
      { line: "", record: { type: "assistant", uuid: "b", parentUuid: "a", message: { role: "assistant", content: [{ type: "text", text: "second" }] } } },
    ];

    expect(readClaudeCodeSession(looped, "fallback").turns.map((turn) => turn.text)).toEqual(["first", "second"]);
  });
});

describe("readCodexSession", () => {
  it("reads typed messages and replies in order, skipping harness context, with function calls as assistant text", () => {
    const session = readCodexSession(codexEntries(), "fallback");

    expect(session.turns.map((turn) => [turn.role, turn.text])).toEqual([
      [TurnRole.User, "Remember the code word PELICAN-42 and the number 7. Reply OK."],
      [TurnRole.Assistant, "OK"],
      [TurnRole.User, "Show the README."],
      [TurnRole.Assistant, '[tool call shell: {"command":["cat","README.md"]}]\n[tool result: # Sample repo]\nThe README says Sample repo.'],
    ]);
  });

  it("takes the thread id, project reference and model, and counts context, reasoning and the image", () => {
    const { header } = readCodexSession(codexEntries(), "fallback");

    expect(header).toMatchObject({
      harness: HarnessKind.Codex,
      nativeSessionId: "019b7a10-0000-7000-8000-00000000a001",
      model: "gpt-sample-model",
      project: {
        cwd: "/home/sample/sample-repo",
        repositoryUrl: "git@github.com:example-org/sample-repo.git",
        branch: "main",
        lastCommit: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
      },
    });
    expect(header.omitted[OmittedKind.HarnessContext]).toBe(1);
    expect(header.omitted[OmittedKind.Reasoning]).toBe(1);
    expect(header.omitted[OmittedKind.Image]).toBe(1);
  });
});

describe("parseJsonl", () => {
  it("skips a half-written last line so a live session reads up to its last complete record", () => {
    expect(parseJsonl('{"type":"user"}\n{"type":"assi').map((entry) => entry.record)).toEqual([{ type: "user" }]);
  });
});

describe("readHarnessSession", () => {
  it("masks secrets in the turns and in every native line before anything else sees them", () => {
    const line = JSON.stringify({
      type: "user",
      uuid: "u1",
      parentUuid: null,
      sessionId: "11111111-2222-4333-8444-555555555555",
      message: { role: "user", content: `deploy with ${SYNTHETIC_SECRETS.anthropicKey} and password=${SYNTHETIC_SECRETS.password}` },
    });

    const collected = readHarnessSession(HarnessKind.ClaudeCode, "/store/p/11111111-2222-4333-8444-555555555555.jsonl", `${line}\n`);
    const everything = JSON.stringify(collected);

    expect(everything).not.toContain(SYNTHETIC_SECRETS.anthropicKey);
    expect(everything).not.toContain(SYNTHETIC_SECRETS.password);
    expect(collected.session.turns[0]!.text).toBe("deploy with [masked:anthropic-key] and password=[masked:assigned-secret]");
    expect(JSON.parse(collected.nativeLines[0]!).message.content).toContain("[masked:anthropic-key]");
  });

  it("falls back to the id in the file name when the lines carry none", () => {
    const line = JSON.stringify({ type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "hi" }] } });

    const collected = readHarnessSession(HarnessKind.Codex, "/s/2027/01/01/rollout-2027-01-01T08-00-00-019b7a10-0000-7000-8000-00000000b002.jsonl", line);

    expect(collected.session.header.nativeSessionId).toBe("019b7a10-0000-7000-8000-00000000b002");
  });
});
