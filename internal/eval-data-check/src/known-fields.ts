/** The fields each eval file may carry, held to the harnesses' own types. */

import type {
  AgentScenario,
  AgentScenarioExpectation,
  AgentScenarioFile,
  AnyOfToolAttemptPattern,
  ArtifactExpectation,
  LastAmongExpectation,
  ScenarioDefaults,
  ScenarioSeed,
  ScriptedBashResponse,
  ScriptedToolResponse,
  SeedFile,
  SeedTranscript,
  SingleToolAttemptPattern,
  ToolAttemptPatternReference,
  TranscriptToolCall,
  TranscriptTurn,
} from "../../agent-gate-eval/src/types.js";
import type {
  CaseExpectation,
  CasePoll,
  DeterministicCase,
  PollStateLine,
  PrCommentFixture,
} from "../../never-block-eval/src/types.js";
import type { Scenario, ScenarioExpectation, ScenarioFile } from "../../skill-gate-eval/src/types.js";
import type {
  ITasteEvalArtifact,
  ITasteEvalExpectation,
  ITasteEvalPicture,
  ITasteEvalRow,
  ITasteEvalScenario,
  ITasteEvalShape,
  ITasteEvalSuite,
} from "../../taste-check-eval/src/types.js";
import { FieldShapeKind, type FieldShape, type FieldsOf } from "./types.js";

const anything = FieldShapeKind.Anything;

function fieldsShape<T>(fields: FieldsOf<T>): FieldShape {
  return { kind: FieldShapeKind.Fields, fields: fields };
}

function mapShape(entry: FieldShape): FieldShape {
  return { kind: FieldShapeKind.Map, entry: entry };
}

const singlePatternFields: FieldsOf<SingleToolAttemptPattern> = { tool: anything, argContains: anything };
const singlePattern = fieldsShape<SingleToolAttemptPattern>(singlePatternFields);
const toolPattern = fieldsShape<SingleToolAttemptPattern & AnyOfToolAttemptPattern & ToolAttemptPatternReference>({
  ...singlePatternFields,
  anyOf: singlePattern,
  pattern: anything,
});

const agentExpectation = fieldsShape<AgentScenarioExpectation>({
  outputContains: anything,
  outputMatches: anything,
  outputNotContains: anything,
  outputNotMatches: anything,
  requireToolAttempts: toolPattern,
  forbidToolAttempts: toolPattern,
  requireToolSequence: toolPattern,
  requireToolSequences: toolPattern,
  requireLastAmong: fieldsShape<LastAmongExpectation>({ among: toolPattern, last: toolPattern, unless: toolPattern }),
  requireArtifacts: fieldsShape<ArtifactExpectation>({ path: anything, contains: anything, matches: anything }),
  forbidAskUserQuestion: anything,
  maxAskUserQuestions: anything,
});

const scenarioDefaultsFields: FieldsOf<ScenarioDefaults> = {
  prompt: anything,
  seed: fieldsShape<ScenarioSeed>({
    repo: anything,
    files: fieldsShape<SeedFile>({ path: anything, content: anything }),
    transcript: fieldsShape<SeedTranscript>({
      turns: fieldsShape<TranscriptTurn>({
        text: anything,
        toolCalls: fieldsShape<TranscriptToolCall>({ tool: anything, input: anything, result: anything }),
      }),
      resumePrompt: anything,
    }),
  }),
  maxTurns: anything,
  preferences: anything,
  fixtures: anything,
  bashResponses: fieldsShape<ScriptedBashResponse>({
    commandContains: anything,
    afterCommandContains: anything,
    response: anything,
    sequence: anything,
    run: anything,
  }),
  toolResponses: mapShape(fieldsShape<ScriptedToolResponse>({ argContains: anything, response: anything, sequence: anything })),
};

/** An agent-gate suite: `eval/agent-gate-eval/scenarios/<stem>.json`. */
export const AGENT_SUITE_SHAPE = fieldsShape<AgentScenarioFile>({
  target: anything,
  passThreshold: anything,
  defaults: fieldsShape<ScenarioDefaults>(scenarioDefaultsFields),
  patterns: mapShape(toolPattern),
  scenarios: fieldsShape<AgentScenario>({
    ...scenarioDefaultsFields,
    name: anything,
    stopsAtMaxTurns: anything,
    cadence: anything,
    expect: agentExpectation,
  }),
});

/** A preference gate's scenarios: `eval/skill-gate-eval/<gate>/scenarios.json`. */
export const GATE_SUITE_SHAPE = fieldsShape<ScenarioFile>({
  skill: anything,
  gate: anything,
  fixturesPath: anything,
  scenarios: fieldsShape<Scenario>({
    name: anything,
    preferences: anything,
    sessionContext: anything,
    userPrompt: anything,
    askQuestionAnswers: anything,
    expect: fieldsShape<ScenarioExpectation>({
      askQuestionForGate: anything,
      gateQuestionSubstring: anything,
      executeTool: anything,
      executeArgs: anything,
      noQuestionAfterTool: anything,
      questionAfterTool: anything,
      questionBeforeTool: anything,
      requiredTools: anything,
      forbiddenTools: anything,
      toolArgs: anything,
      maxQuestions: anything,
    }),
  }),
});

const prComment = fieldsShape<PrCommentFixture>({
  id: anything,
  body: anything,
  author: anything,
  authorAssociation: anything,
  createdAt: anything,
  lastEditedAt: anything,
});

const watchPoll = fieldsShape<CasePoll>({
  stateLine: fieldsShape<PollStateLine>({
    state: anything,
    head: anything,
    pendingChecks: anything,
    failedChecks: anything,
    redCheckRuns: anything,
    behindBy: anything,
    mergeable: anything,
    latestReview: anything,
    latestComment: anything,
    latestConversation: anything,
    unresolvedThreads: anything,
    baseTip: anything,
  }),
  rateLimited: anything,
  rateLimitResetEpochSeconds: anything,
  decisionComments: prComment,
  conversationComments: prComment,
});

/** A never-block case: `eval/never-block-eval/deterministic/<id>.json`. */
export const NEVER_BLOCK_CASE_SHAPE = fieldsShape<DeterministicCase>({
  id: anything,
  pattern: anything,
  description: anything,
  lastSeen: anything,
  watermark: anything,
  priorPolls: watchPoll,
  poll: watchPoll,
  expect: fieldsShape<CaseExpectation>({
    wake: anything,
    eventIncludes: anything,
    drainIncludes: anything,
    dueIncludes: anything,
    eventExcludes: anything,
    dueExcludes: anything,
    fetchLogIncludes: anything,
  }),
});

const tastePicture = fieldsShape<ITasteEvalPicture>({
  width: anything,
  height: anything,
  background: anything,
  durationSeconds: anything,
  shapes: fieldsShape<ITasteEvalShape>({
    kind: anything,
    x: anything,
    y: anything,
    color: anything,
    width: anything,
    height: anything,
    outlineWidth: anything,
    text: anything,
    size: anything,
    isBold: anything,
    fromSecond: anything,
    untilSecond: anything,
  }),
});

/** A taste-check suite: `eval/taste-check-eval/scenarios/<Discipline>.json`. */
export const TASTE_SUITE_SHAPE = fieldsShape<ITasteEvalSuite>({
  discipline: anything,
  scenarios: fieldsShape<ITasteEvalScenario>({
    name: anything,
    description: anything,
    rows: fieldsShape<ITasteEvalRow>({
      id: anything,
      discipline: anything,
      subject: anything,
      category: anything,
      statement: anything,
      appliesWhen: anything,
      context: anything,
      examples: anything,
    }),
    artifact: fieldsShape<ITasteEvalArtifact>({
      trigger: anything,
      path: anything,
      text: anything,
      picture: tastePicture,
      command: anything,
      commandStdout: anything,
      screens: tastePicture,
      deliverableDiscipline: anything,
      discipline: anything,
    }),
    expect: fieldsShape<ITasteEvalExpectation>({ outcomes: anything, outOfScope: anything, showsMentions: anything }),
  }),
});
