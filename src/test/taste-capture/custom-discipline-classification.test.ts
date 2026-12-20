import { describe, expect, it, vi } from "vitest";
import type { ITasteCustomDiscipline } from "../../../packages/mcps/src/shared/taste-profile/types.js";
import { validateExtractedChoices } from "../../taste-capture/choice-validation.js";
import { CAPTURE_DISCIPLINES, CAPTURE_OUTPUT_SCHEMA, CAPTURE_SYSTEM_PROMPT, CUSTOM_DISCIPLINE_GUIDANCE } from "../../taste-capture/constants.js";
import { extractChoicesWithClaude } from "../../taste-capture/model-extraction.js";
import type { ChatTurn, ModelCommandRunner } from "../../taste-capture/types.js";
import { judgeCommentsWithClaude, validateCommentJudgements } from "../../taste-review/comment-judgement.js";
import { REVIEW_OUTPUT_SCHEMA, REVIEW_SYSTEM_PROMPT } from "../../taste-review/constants.js";
import type { CandidateComment } from "../../taste-review/types.js";

const slideDecks: ITasteCustomDiscipline = {
  id: "td_4f1c2a9b7e03",
  name: "Slide decks",
  coversLine: "presentation slides: layout, text density, chart style",
  createdAt: "2026-12-18T00:00:00.000Z",
  updatedAt: "2026-12-18T00:00:00.000Z",
};

const turn: ChatTurn = {
  said: "one idea per slide, always",
  context: "Slide 3 holds four charts.",
  recordedAt: "2026-12-18T10:00:00.000Z",
  lineStartOffset: 0,
};

const candidate: CandidateComment = {
  commentKey: "line:1",
  url: "https://github.com/octo/app/pull/4#discussion_r1",
  said: "one idea per slide",
  context: "Line comment on deck.md",
  createdAt: "2026-12-18T10:00:00Z",
};

function runnerAnswering(answerKey: string) {
  return vi.fn<ModelCommandRunner>(() => ({
    status: 0,
    stdout: JSON.stringify({ is_error: false, structured_output: { [answerKey]: [] } }),
  }));
}

function readCall(runCommand: ReturnType<typeof runnerAnswering>) {
  const [, args, options] = runCommand.mock.calls[0];
  return {
    systemPrompt: args[args.indexOf("--system-prompt") + 1],
    outputSchema: JSON.parse(args[args.indexOf("--json-schema") + 1]),
    input: JSON.parse(options.input as string),
  };
}

describe("classification with custom disciplines", () => {
  it("sends chat capture's built-in prompt, schema and input unchanged when there are none", () => {
    const runCommand = runnerAnswering("choices");

    extractChoicesWithClaude({ turns: [turn], runDir: "/run", timeoutMs: 1000, customDisciplines: [] }, runCommand);

    const modelCall = readCall(runCommand);
    expect(modelCall.systemPrompt).toBe(CAPTURE_SYSTEM_PROMPT);
    expect(modelCall.outputSchema).toEqual(JSON.parse(JSON.stringify(CAPTURE_OUTPUT_SCHEMA)));
    expect(modelCall.input).not.toHaveProperty("customDisciplines");
  });

  it("adds the rule, the ids and the definitions as data to chat capture's call", () => {
    const runCommand = runnerAnswering("choices");

    extractChoicesWithClaude({ turns: [turn], runDir: "/run", timeoutMs: 1000, customDisciplines: [slideDecks] }, runCommand);

    const modelCall = readCall(runCommand);
    expect(modelCall.systemPrompt).toBe(`${CAPTURE_SYSTEM_PROMPT} ${CUSTOM_DISCIPLINE_GUIDANCE}`);
    expect(modelCall.systemPrompt).not.toContain(slideDecks.coversLine);
    expect(modelCall.outputSchema.properties.choices.items.properties.discipline.enum).toEqual([
      ...CAPTURE_DISCIPLINES,
      slideDecks.id,
    ]);
    expect(modelCall.input.customDisciplines).toEqual([
      { id: slideDecks.id, name: slideDecks.name, coversLine: slideDecks.coversLine },
    ]);
    expect(CAPTURE_OUTPUT_SCHEMA.properties.choices.items.properties.discipline.enum).toEqual(CAPTURE_DISCIPLINES);
  });

  it("adds the same to review comment collection's call", () => {
    const runCommand = runnerAnswering("comments");

    judgeCommentsWithClaude({ candidates: [candidate], runDir: "/run", timeoutMs: 1000, customDisciplines: [slideDecks] }, runCommand);

    const modelCall = readCall(runCommand);
    expect(modelCall.systemPrompt).toBe(`${REVIEW_SYSTEM_PROMPT} ${CUSTOM_DISCIPLINE_GUIDANCE}`);
    expect(modelCall.outputSchema.properties.comments.items.properties.discipline.enum).toContain(slideDecks.id);
    expect(REVIEW_OUTPUT_SCHEMA.properties.comments.items.properties.discipline.enum).not.toContain(slideDecks.id);
    expect(modelCall.input.customDisciplines).toHaveLength(1);
  });

  it("keeps a choice filed under a defined custom discipline and drops one under an undefined id", () => {
    const rawChoice = {
      turnIndex: 0,
      quote: "one idea per slide",
      polarity: "Preferred",
      subject: "Product",
      discipline: slideDecks.id,
      decided: "One idea per slide",
    };

    expect(validateExtractedChoices([rawChoice], [turn], [slideDecks]).map((choice) => choice.discipline)).toEqual([
      slideDecks.id,
    ]);
    expect(validateExtractedChoices([rawChoice], [turn])).toEqual([]);
  });

  it("keeps a review comment judged under a defined custom discipline and drops one under an undefined id", () => {
    const judgement = { commentIndex: 0, authorship: "Person", isTaste: true, discipline: slideDecks.id, decided: "One idea per slide" };

    expect(validateCommentJudgements([judgement], [candidate], [slideDecks]).map((judged) => judged.discipline)).toEqual([
      slideDecks.id,
    ]);
    expect(validateCommentJudgements([judgement], [candidate])).toEqual([]);
  });
});
