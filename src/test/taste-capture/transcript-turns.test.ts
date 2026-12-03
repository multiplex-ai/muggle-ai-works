import { describe, expect, it } from "vitest";
import { collectChatTurns } from "../../taste-capture/transcript-turns.js";
import { agentEntry, toolResultEntry, typedEntry } from "./fixtures.js";

const SINCE_MS = Date.parse("2026-12-01T00:00:00.000Z");
const AT = "2026-12-01T10:00:00.000Z";

function turnsOf(entries: Record<string, unknown>[], lookbackEntries: Record<string, unknown>[] = []) {
  return collectChatTurns({
    lines: entries.map((entry, index) => ({ lineText: JSON.stringify(entry), startOffset: index * 100 })),
    lookbackLines: lookbackEntries.map((entry) => JSON.stringify(entry)),
    captureSinceMs: SINCE_MS,
  });
}

describe("collectChatTurns: typed messages", () => {
  it("keeps a typed message with the agent text it answered", () => {
    const turns = turnsOf([agentEntry("Here is the headline.", AT), typedEntry("that is crap", AT)]);

    expect(turns).toEqual([
      { said: "that is crap", context: "Here is the headline.", recordedAt: AT, cwd: "/work/app", lineStartOffset: 100 },
    ]);
  });

  it("takes the context from before the position, keeping only its tail", () => {
    const turns = turnsOf([typedEntry("no", AT)], [agentEntry(`${"a".repeat(600)}END`, AT)]);

    expect(turns[0].context).toHaveLength(400);
    expect(turns[0].context.endsWith("END")).toBe(true);
  });

  it("ignores sidechain agent text", () => {
    const turns = turnsOf([agentEntry("main", AT), agentEntry("side", AT, { isSidechain: true }), typedEntry("no", AT)]);

    expect(turns[0].context).toBe("main");
  });

  it.each([
    ["a message with no human origin", typedEntry("hi", AT, { origin: undefined })],
    ["another origin", typedEntry("hi", AT, { origin: { kind: "task-notification" } })],
    ["a sidechain message", typedEntry("hi", AT, { isSidechain: true })],
    ["a meta message", typedEntry("hi", AT, { isMeta: true })],
    ["a programmatic session", typedEntry("hi", AT, { entrypoint: "sdk-cli" })],
    ["a message from before the opt-in", typedEntry("hi", "2026-11-30T23:59:59.000Z")],
    ["a slash command", typedEntry("/mdo build it", AT)],
    ["an interrupt marker", typedEntry("[Request interrupted by user]", AT)],
    ["a harness-only message", typedEntry("<command-name>/clear</command-name><command-args></command-args>", AT)],
    ["agent text", agentEntry("hi", AT)],
  ])("drops %s", (_label, entry) => {
    expect(turnsOf([entry])).toEqual([]);
  });

  it("removes the harness blocks around what was typed", () => {
    const wrapped = [
      "<system-reminder>secret rules</system-reminder>",
      "<ide_opened_file>app.ts</ide_opened_file>",
      '<pasted_content id="1">pasted text</pasted_content>',
      "<local-command-stdout>output</local-command-stdout>",
      "use blue",
      "<task-notification>done</task-notification>",
    ].join("\n");

    expect(turnsOf([typedEntry(wrapped, AT)])[0].said).toBe("use blue");
  });

  it("joins text blocks and skips images", () => {
    const content = [{ type: "image", source: {} }, { type: "text", text: "this looks wrong" }];

    expect(turnsOf([typedEntry("", AT, { message: { role: "user", content: content } })])[0].said).toBe("this looks wrong");
  });

  it("caps a turn at 1500 characters", () => {
    expect(turnsOf([typedEntry("no ".repeat(1000), AT)])[0].said).toHaveLength(1500);
  });

  it("screens what was said and what it answered, including phone numbers", () => {
    const turns = turnsOf([
      agentEntry("I will mail jane.doe@example.com", AT),
      typedEntry("no, ring 415-555-0123, password=hunter22", AT),
    ]);

    expect(turns[0].context).toBe("I will mail [REDACTED]");
    expect(turns[0].said).toBe("no, ring [REDACTED], [REDACTED]");
  });

  it("skips a line that is not JSON", () => {
    const turns = collectChatTurns({ lines: [{ lineText: "{torn", startOffset: 0 }], lookbackLines: [], captureSinceMs: SINCE_MS });

    expect(turns).toEqual([]);
  });
});

describe("collectChatTurns: picks", () => {
  it("makes one turn per answered question, with the question as context", () => {
    const resultText =
      'Your questions have been answered: "Which color?"="Blue, the dark one", "Rename \\"Save\\"?"="No". You can now continue with these answers in mind.';
    const turns = turnsOf([toolResultEntry(resultText.replace(/\\"/g, '"'), AT)]);

    expect(turns.map((turn) => [turn.context, turn.said])).toEqual([
      ["Which color?", "Blue, the dark one"],
      ['Rename "Save"?', "No"],
    ]);
    expect(turns[0].lineStartOffset).toBe(0);
  });

  it("reads the older wording and block content", () => {
    const content = [
      {
        type: "tool_result",
        content: [{ type: "text", text: 'User has answered your questions: "Ship it?"="Not yet". You can continue.' }],
      },
    ];

    expect(turnsOf([toolResultEntry("", AT, { message: { role: "user", content: content } })])[0].said).toBe("Not yet");
  });

  it.each([
    ["another tool's result", toolResultEntry('file says "a"="b"', AT)],
    ["a sidechain pick", toolResultEntry('Your questions have been answered: "a"="b".', AT, { isSidechain: true })],
    ["a pick from before the opt-in", toolResultEntry('Your questions have been answered: "a"="b".', "2026-11-01T00:00:00.000Z")],
    ["a programmatic pick", toolResultEntry('Your questions have been answered: "a"="b".', AT, { entrypoint: "sdk-ts" })],
  ])("drops %s", (_label, entry) => {
    expect(turnsOf([entry])).toEqual([]);
  });
});
