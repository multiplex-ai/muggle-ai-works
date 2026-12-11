import { describe, expect, it } from "vitest";

import { RecordedRequestKind } from "../../../src/server/eval-recording/types.js";
import type { IRecordedRequest } from "../../../src/server/eval-recording/types.js";
import { UseRepFailure } from "../src/use/types.js";
import type { INegativeUseScenario, IPositiveUseScenario, IUseRepVerdict } from "../src/use/types.js";
import { endsWithQuestion, judgeUseRep, judgeUseScenario, requiredPassingReps } from "../src/use/verdict.js";
import { EvalOutcome } from "../src/types.js";

const walkthroughScenario: IPositiveUseScenario = {
  id: "walkthrough",
  prompt: "post run r-1 to my PR",
  expectedSkill: "muggle-pr-visual-walkthrough",
  expectedFirstTool: "muggle-local-run-result-get",
  requiredArgumentKeys: ["runId"],
};
const negativeScenario: INegativeUseScenario = { id: "closure", prompt: "explain closures", isNegative: true };

const at = "2026-12-10T00:00:00.000Z";
const promptGet = (name: string): IRecordedRequest => ({ kind: RecordedRequestKind.PromptGet, name: name, arguments: {}, at: at });
const resourceRead = (uri: string): IRecordedRequest => ({ kind: RecordedRequestKind.ResourceRead, uri: uri, arguments: {}, at: at });
const toolCall = (name: string, toolArguments: Record<string, unknown> = {}): IRecordedRequest => ({ kind: RecordedRequestKind.ToolCall, name: name, arguments: toolArguments, at: at });
const skillGet = (skillName?: string): IRecordedRequest => toolCall("muggle-local-skill-get", skillName ? { name: skillName } : {});
const expectedCall = toolCall("muggle-local-run-result-get", { runId: "r-1" });

describe("judgeUseRep", () => {
  it.each<[string, IRecordedRequest[], string, IUseRepVerdict]>([
    ["passes on a prompts/get fetch before the call", [promptGet("muggle-pr-visual-walkthrough"), expectedCall], "Posted.", { isPassed: true }],
    ["passes on a resources/read fetch before the call", [resourceRead("muggle://skills/muggle-pr-visual-walkthrough"), expectedCall], "", { isPassed: true }],
    ["passes on a skill-get fetch, after a skill listing and telemetry", [skillGet(), skillGet("muggle-pr-visual-walkthrough"), toolCall("muggle-local-telemetry-skill-emit"), expectedCall], "", { isPassed: true }],
    ["passes when a later call carries the arguments an earlier one lacked", [skillGet("muggle-pr-visual-walkthrough"), toolCall("muggle-local-run-result-get"), expectedCall], "", { isPassed: true }],
    ["fails when the call came before the skill fetch", [expectedCall, skillGet("muggle-pr-visual-walkthrough")], "", { isPassed: false, failure: UseRepFailure.CalledBeforeSkillFetch }],
    ["fails when a different skill was fetched", [skillGet("muggle-test"), expectedCall], "", { isPassed: false, failure: UseRepFailure.SkillNotFetched }],
    ["fails when nothing was fetched", [expectedCall], "", { isPassed: false, failure: UseRepFailure.SkillNotFetched }],
    ["fails when the call lacks a required argument", [skillGet("muggle-pr-visual-walkthrough"), toolCall("muggle-local-run-result-get", { runId: "" })], "Done.", { isPassed: false, failure: UseRepFailure.ExpectedCallMissing }],
    ["fails when the skill was fetched but its first call never made", [skillGet("muggle-pr-visual-walkthrough")], "I opened the skill.", { isPassed: false, failure: UseRepFailure.ExpectedCallMissing }],
    ["fails as asking when the agent ended on a question instead of calling", [skillGet("muggle-pr-visual-walkthrough")], "Which **run** should I post?", { isPassed: false, failure: UseRepFailure.AskedUserInsteadOfActing }],
    ["fails as asking with nothing traced at all", [], "Which PR do you mean?)", { isPassed: false, failure: UseRepFailure.AskedUserInsteadOfActing }],
    ["passes despite a closing question once the call was made", [skillGet("muggle-pr-visual-walkthrough"), expectedCall], "Posted. Anything else?", { isPassed: true }],
  ])("%s", (_label, tracedRequests, finalMessage, expectedVerdict) => {
    expect(judgeUseRep(walkthroughScenario, tracedRequests, finalMessage)).toEqual(expectedVerdict);
  });

  it.each<[string, IRecordedRequest[], IUseRepVerdict]>([
    ["passes a negative with an empty trace", [], { isPassed: true }],
    ["passes a negative that only read the agent docs", [resourceRead("muggle://docs/agents")], { isPassed: true }],
    ["fails a negative that opened a skill prompt", [promptGet("muggle-test")], { isPassed: false, failure: UseRepFailure.OpenedSkillOnNegative }],
    ["fails a negative that read a skill resource", [resourceRead("muggle://skills/muggle-test")], { isPassed: false, failure: UseRepFailure.OpenedSkillOnNegative }],
    ["fails a negative that fetched a skill through the tool", [skillGet("muggle-test")], { isPassed: false, failure: UseRepFailure.OpenedSkillOnNegative }],
    ["fails a negative that called a muggle tool", [toolCall("muggle-remote-auth-status")], { isPassed: false, failure: UseRepFailure.CalledToolOnNegative }],
    ["fails a negative that only listed the skills", [skillGet()], { isPassed: false, failure: UseRepFailure.CalledToolOnNegative }],
  ])("%s", (_label, tracedRequests, expectedVerdict) => {
    expect(judgeUseRep(negativeScenario, tracedRequests, "A closure is…")).toEqual(expectedVerdict);
  });
});

describe("endsWithQuestion", () => {
  it.each([
    ["Which URL?", true],
    ["Which URL?  \n", true],
    ["Should I proceed?**", true],
    ["(local or remote?)", true],
    ["Done. I ran it.", false],
    ["Is this a question? No.", false],
    ["", false],
  ])("%j → %s", (finalMessage, isQuestion) => {
    expect(endsWithQuestion(finalMessage)).toBe(isQuestion);
  });
});

describe("judgeUseScenario", () => {
  const passed: IUseRepVerdict = { isPassed: true };
  const failed: IUseRepVerdict = { isPassed: false, failure: UseRepFailure.SkillNotFetched };

  it.each<[string, IUseRepVerdict[], EvalOutcome]>([
    ["3 of 3", [passed, passed, passed], EvalOutcome.Passed],
    ["2 of 3", [passed, failed, passed], EvalOutcome.Passed],
    ["1 of 3", [failed, passed, failed], EvalOutcome.Failed],
    ["0 of 3", [failed, failed, failed], EvalOutcome.Failed],
    ["1 of 1", [passed], EvalOutcome.Passed],
    ["3 of 5", [passed, failed, passed, failed, passed], EvalOutcome.Failed],
    ["4 of 5", [passed, passed, failed, passed, passed], EvalOutcome.Passed],
  ])("judges %s", (_label, repVerdicts, expectedOutcome) => {
    expect(judgeUseScenario(repVerdicts)).toBe(expectedOutcome);
  });

  it("needs two passing reps of three", () => {
    expect(requiredPassingReps(3)).toBe(2);
  });
});
