import { describe, expect, it } from "vitest";
import { validateExtractedChoices } from "../../taste-capture/choice-validation.js";
import type { ChatTurn } from "../../taste-capture/types.js";

const turn: ChatTurn = {
  said: "that headline is fucking awful, say what it does",
  context: "Headline: Ship Faster Than Ever!!!",
  recordedAt: "2026-12-01T10:00:00.000Z",
  lineStartOffset: 0,
};

const rawChoice = {
  turnIndex: 0,
  quote: "that headline is fucking awful",
  polarity: "Rejected",
  subject: "Writing",
  discipline: "WebUi",
  decided: "Rejected the hero headline",
  rejectedSample: "Ship Faster Than Ever!!!",
};

function validateOne(overrides: Record<string, unknown>) {
  return validateExtractedChoices([{ ...rawChoice, ...overrides }], [turn]);
}

describe("validateExtractedChoices", () => {
  it("keeps the user's words verbatim and the sample from the context", () => {
    expect(validateOne({})).toEqual([
      {
        turn: turn,
        quote: "that headline is fucking awful",
        polarity: "Rejected",
        subject: "Writing",
        discipline: "WebUi",
        decided: "Rejected the hero headline",
        rejectedSample: "Ship Faster Than Ever!!!",
      },
    ]);
  });

  it.each([
    ["a quote the user did not type", { quote: "that headline is awful" }],
    ["an empty quote", { quote: "  " }],
    ["an unknown turn", { turnIndex: 3 }],
    ["an unknown polarity", { polarity: "Neutral" }],
    ["an unknown subject", { subject: "Weather" }],
    ["the General discipline", { discipline: "General" }],
    ["no decision", { decided: "" }],
  ])("drops %s", (_label, overrides) => {
    expect(validateOne(overrides)).toEqual([]);
  });

  it("keeps a choice about how code is written", () => {
    expect(validateOne({ discipline: "Code" })[0].discipline).toBe("Code");
  });

  it("drops items that are not objects", () => {
    expect(validateExtractedChoices([null, "x", 4], [turn])).toEqual([]);
  });

  it("gives a rejection without a usable sample the context", () => {
    expect(validateOne({ rejectedSample: "an invented headline" })[0].rejectedSample).toBe(turn.context);
    expect(validateOne({ rejectedSample: undefined })[0].rejectedSample).toBe(turn.context);
  });

  it("gives a preference no sample unless it is in the context", () => {
    expect(validateOne({ polarity: "Preferred", rejectedSample: "invented" })[0]).not.toHaveProperty("rejectedSample");
  });

  it("screens and caps the model's own description", () => {
    const [choice] = validateOne({ decided: `Mail jane.doe@example.com ${"x".repeat(300)}` });

    expect(choice.decided).toContain("[REDACTED]");
    expect(choice.decided).toHaveLength(200);
  });

  it("caps the quote at 300 characters", () => {
    const longTurn = { ...turn, said: "no ".repeat(200) };

    const [choice] = validateExtractedChoices([{ ...rawChoice, quote: longTurn.said }], [longTurn]);

    expect(choice.quote).toBe(longTurn.said.slice(0, 300));
  });
});
