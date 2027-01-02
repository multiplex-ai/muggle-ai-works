import { describe, expect, it } from "vitest";
import { buildBrief, buildTranscript } from "../../session-hub/converter/brief-writer.js";
import { buildClaudeSession } from "../../session-hub/converter/claude-session-writer.js";
import { buildCodexRollout } from "../../session-hub/converter/codex-rollout-writer.js";
import { buildFullContinuation } from "../../session-hub/converter/full-continuation.js";
import { claudeProjectDirName, uuidV7 } from "../../session-hub/converter/ids.js";
import { readClaudeCodeSession } from "../../session-hub/neutral-form/claude-code-reader.js";
import { readCodexSession } from "../../session-hub/neutral-form/codex-reader.js";
import { parseJsonl } from "../../session-hub/neutral-form/jsonl.js";
import { HarnessKind, TurnRole } from "../../session-hub/types.js";
import { readSessionHubFixture } from "./fixtures.js";

const NOW_MS = Date.UTC(2027, 0, 1, 16, 30, 0);
const claudeSession = () => readClaudeCodeSession(parseJsonl(readSessionHubFixture("claude-code-session.jsonl")), "fallback");
const codexSession = () => readCodexSession(parseJsonl(readSessionHubFixture("codex-rollout.jsonl")), "fallback");
interface ParsedLine {
  type: string;
  uuid?: string;
  parentUuid?: string | null;
  sessionId?: string;
  cwd?: string;
  message: { content: { text: string }[] };
  payload: { type?: string; role?: string; id?: string; session_id?: string; cwd?: string; content: { text: string }[] };
}

const records = (lines: string[]) => lines.map((line) => JSON.parse(line) as ParsedLine);

describe("buildCodexRollout", () => {
  it("writes the proven line set: session_meta, then per exchange the start, context, messages and completion", () => {
    const rollout = buildCodexRollout(claudeSession().turns, "/dest/repo", NOW_MS);
    const kinds = records(rollout.lines).map((record) => (record.type === "event_msg" || record.type === "response_item" ? `${record.type}:${record.payload.type}` : record.type));

    const exchange = ["event_msg:task_started", "turn_context", "response_item:message", "event_msg:item_completed", "event_msg:item_completed", "response_item:message", "event_msg:task_complete"];
    expect(kinds).toEqual(["session_meta", ...exchange, ...exchange, ...exchange]);
  });

  it("names the file rollout-<stamp>-<thread id> under the day's folders and points every cwd at the destination", () => {
    const rollout = buildCodexRollout(claudeSession().turns, "/dest/repo", NOW_MS);
    const [meta, ...rest] = records(rollout.lines);

    expect(rollout.relativePath).toHaveLength(4);
    expect(rollout.relativePath[3]).toMatch(new RegExp(`^rollout-\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}-${rollout.nativeSessionId}\\.jsonl$`));
    expect(meta!.payload).toMatchObject({ id: rollout.nativeSessionId, session_id: rollout.nativeSessionId, cwd: "/dest/repo" });
    expect(rest.filter((record) => record.type === "turn_context").every((record) => record.payload.cwd === "/dest/repo")).toBe(true);
  });

  it("carries every user message and reply as its own text", () => {
    const rollout = buildCodexRollout(claudeSession().turns, "/dest/repo", NOW_MS);
    const messages = records(rollout.lines).filter((record) => record.type === "response_item").map((record) => [record.payload.role, record.payload.content[0].text]);

    expect(messages[0]).toEqual(["user", "Remember the code word HERON-19 and the number 3. Reply OK."]);
    expect(messages[5]).toEqual(["assistant", "HERON-19, with the number 3."]);
  });

  it("opens with a placeholder user message when the source begins with an assistant turn", () => {
    const rollout = buildCodexRollout([{ role: TurnRole.Assistant, text: "Hello first", timestamp: null, toolCallCount: 0 }], "/d", NOW_MS);

    expect(records(rollout.lines)[3]!.payload.content[0].text).toBe("[no user message]");
  });
});

describe("buildClaudeSession", () => {
  it("links one line per turn by parentUuid under the destination's project folder", () => {
    const session = buildClaudeSession(codexSession().turns, "C:\\dest\\repo", NOW_MS, "gpt-sample-model");
    const lines = records(session.lines);

    expect(session.relativePath).toEqual(["C--dest-repo", `${session.nativeSessionId}.jsonl`]);
    expect(lines.map((line) => line.type)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(lines[0]!.parentUuid).toBeNull();
    lines.slice(1).forEach((line, index) => expect(line.parentUuid).toBe(lines[index]!.uuid));
    expect(lines.every((line) => line.sessionId === session.nativeSessionId && line.cwd === "C:\\dest\\repo")).toBe(true);
    expect(lines[1]!.message.content[0].text).toBe("OK");
  });
});

describe("buildFullContinuation", () => {
  it("keeps every native line under a new session id with each cwd at the destination", () => {
    const nativeLines = readSessionHubFixture("claude-code-session.jsonl").trim().split("\n");

    const continuation = buildFullContinuation({
      harness: HarnessKind.ClaudeCode,
      nativeLines: nativeLines,
      sourceSessionId: "0b6f3c2e-1d4a-4c8e-9f21-7a5b3c9d1e01",
      destinationCwd: "/dest/repo",
      nowMs: NOW_MS,
    });
    const lines = records(continuation.lines);

    expect(lines).toHaveLength(nativeLines.length);
    expect(continuation.lines.join("\n")).not.toContain("0b6f3c2e-1d4a-4c8e-9f21-7a5b3c9d1e01");
    expect(lines.filter((line) => "sessionId" in line).every((line) => line.sessionId === continuation.nativeSessionId)).toBe(true);
    expect(lines.filter((line) => "cwd" in line).every((line) => line.cwd === "/dest/repo")).toBe(true);
    expect(continuation.relativePath).toEqual([claudeProjectDirName("/dest/repo"), `${continuation.nativeSessionId}.jsonl`]);
  });

  it("names a Codex continuation as a new rollout and rewrites its session_meta", () => {
    const nativeLines = readSessionHubFixture("codex-rollout.jsonl").trim().split("\n");

    const continuation = buildFullContinuation({
      harness: HarnessKind.Codex,
      nativeLines: nativeLines,
      sourceSessionId: "019b7a10-0000-7000-8000-00000000a001",
      destinationCwd: "/dest/repo",
      nowMs: NOW_MS,
    });

    expect(records(continuation.lines)[0]!.payload).toMatchObject({ id: continuation.nativeSessionId, cwd: "/dest/repo" });
    expect(continuation.relativePath[3]).toContain(continuation.nativeSessionId);
  });
});

describe("briefs", () => {
  it("names the project, the last request and reply, and where the transcript is", () => {
    const { header, turns } = codexSession();

    const brief = buildBrief(header, turns, "/h/handoffs/abc/transcript.md");

    expect(brief).toContain("- Repository: git@github.com:example-org/sample-repo.git");
    expect(brief).toContain("- Last commit: a1b2c3d4e5f60718293a4b5c6d7e8f9012345678");
    expect(brief).toContain("## Last request\n\nShow the README.");
    expect(brief).toContain("/h/handoffs/abc/transcript.md holds all 4 turns");
    expect(buildTranscript(header, turns)).toContain("## User — 2027-01-01T11:00:03.000Z\n\nRemember the code word PELICAN-42");
  });
});

describe("uuidV7", () => {
  it("stamps the time into the first 48 bits with version 7", () => {
    const id = uuidV7(NOW_MS);

    expect(parseInt(id.replace(/-/g, "").slice(0, 12), 16)).toBe(NOW_MS);
    expect(id[14]).toBe("7");
  });
});
