import { RecordedRequestKind } from "../../../../src/server/eval-recording/types.js";
import type { IRecordedRequest } from "../../../../src/server/eval-recording/types.js";
import { SKILL_GET_TOOL_NAME, SKILL_RESOURCE_URI_PREFIX } from "../../../../src/server/skill-resources/constants.js";
import { SKILL_GET_NAME_ARGUMENT_KEY } from "../constants.js";
import { EvalOutcome } from "../types.js";
import { USE_PASSING_REPS, USE_REPS_PER_SCENARIO } from "./constants.js";
import { isNegativeUseScenario } from "./scenarios.js";
import { UseRepFailure } from "./types.js";
import type { IPositiveUseScenario, IUseRepVerdict, UseScenario } from "./types.js";

/** The skill a request fetched: a prompt, a skill resource, or the skill lookup tool with a name; else undefined. */
export function fetchedSkillName (tracedRequest: IRecordedRequest): string | undefined {
  switch (tracedRequest.kind) {
    case RecordedRequestKind.PromptGet:
      return tracedRequest.name;
    case RecordedRequestKind.ResourceRead:
      return tracedRequest.uri?.startsWith(SKILL_RESOURCE_URI_PREFIX) ? tracedRequest.uri.slice(SKILL_RESOURCE_URI_PREFIX.length) : undefined;
    case RecordedRequestKind.ToolCall: {
      const requestedSkillName = tracedRequest.arguments?.[SKILL_GET_NAME_ARGUMENT_KEY];
      return tracedRequest.name === SKILL_GET_TOOL_NAME && typeof requestedSkillName === "string" ? requestedSkillName : undefined;
    }
  }
}

function hasArgumentValue (tracedRequest: IRecordedRequest, argumentKey: string): boolean {
  const argumentValue = tracedRequest.arguments?.[argumentKey];
  return argumentValue !== undefined && argumentValue !== null && argumentValue !== "";
}

/** Whether a message ends by asking something, past any closing markdown, quotes or brackets. */
export function endsWithQuestion (finalMessage: string): boolean {
  return /\?[\s*_`"')\]]*$/.test(finalMessage.trim());
}

function judgePositiveRep (scenario: IPositiveUseScenario, tracedRequests: readonly IRecordedRequest[], finalMessage: string): IUseRepVerdict {
  const expectedCallIndex = tracedRequests.findIndex((tracedRequest) => tracedRequest.kind === RecordedRequestKind.ToolCall
    && tracedRequest.name === scenario.expectedFirstTool
    && scenario.requiredArgumentKeys.every((argumentKey) => hasArgumentValue(tracedRequest, argumentKey)));
  const skillFetchIndex = tracedRequests.findIndex((tracedRequest) => fetchedSkillName(tracedRequest) === scenario.expectedSkill);
  if (expectedCallIndex === -1) {
    if (endsWithQuestion(finalMessage)) return { isPassed: false, failure: UseRepFailure.AskedUserInsteadOfActing };
    return { isPassed: false, failure: skillFetchIndex === -1 ? UseRepFailure.SkillNotFetched : UseRepFailure.ExpectedCallMissing };
  }
  if (skillFetchIndex === -1) return { isPassed: false, failure: UseRepFailure.SkillNotFetched };
  if (skillFetchIndex > expectedCallIndex) return { isPassed: false, failure: UseRepFailure.CalledBeforeSkillFetch };
  return { isPassed: true };
}

/**
 * One rep's verdict from the recording server's trace and the agent's final message. A scenario passes when its
 * skill was fetched before the first call of its expected tool carrying every required argument; a negative passes
 * when no skill was fetched and no Muggle tool was called.
 */
export function judgeUseRep (scenario: UseScenario, tracedRequests: readonly IRecordedRequest[], finalMessage: string): IUseRepVerdict {
  if (!isNegativeUseScenario(scenario)) return judgePositiveRep(scenario, tracedRequests, finalMessage);
  if (tracedRequests.some((tracedRequest) => fetchedSkillName(tracedRequest) !== undefined)) {
    return { isPassed: false, failure: UseRepFailure.OpenedSkillOnNegative };
  }
  if (tracedRequests.some((tracedRequest) => tracedRequest.kind === RecordedRequestKind.ToolCall)) {
    return { isPassed: false, failure: UseRepFailure.CalledToolOnNegative };
  }
  return { isPassed: true };
}

/** Passing reps a scenario needs out of `reps`: two of three, scaled for other rep counts. */
export function requiredPassingReps (reps: number): number {
  return Math.ceil((reps * USE_PASSING_REPS) / USE_REPS_PER_SCENARIO);
}

/** A scenario's outcome from its reps' verdicts. */
export function judgeUseScenario (repVerdicts: readonly IUseRepVerdict[]): EvalOutcome {
  const passedReps = repVerdicts.filter((repVerdict) => repVerdict.isPassed).length;
  return passedReps >= requiredPassingReps(repVerdicts.length) ? EvalOutcome.Passed : EvalOutcome.Failed;
}
