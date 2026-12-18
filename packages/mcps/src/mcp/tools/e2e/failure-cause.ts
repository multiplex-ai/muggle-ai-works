import type { IUpstreamResponse } from "../../e2e/types.js";
import {
  FAILURE_CAUSE_CATALOG,
  FAILURE_CAUSE_FIELD,
  FAILURE_GUIDANCE_FIELD,
  FIX_OWNER_LABELS,
  UNKNOWN_FAILURE_CAUSE_ENTRY,
} from "./failure-cause-constants.js";
import { FailureCauseCode, FixOwner, type IFailureCause, type IFailureGuidance } from "./failure-cause-types.js";

function isFailureCauseCode(candidate: string): candidate is FailureCauseCode {
  return (Object.values(FailureCauseCode) as string[]).includes(candidate);
}

function isFixOwner(candidate: unknown): candidate is FixOwner {
  return typeof candidate === "string" && (Object.values(FixOwner) as string[]).includes(candidate);
}

function readFailureCause(runData: Record<string, unknown>): IFailureCause | undefined {
  const storedCause = runData[FAILURE_CAUSE_FIELD];
  if (typeof storedCause !== "object" || storedCause === null) {
    return undefined;
  }
  const causeCode = (storedCause as Record<string, unknown>).code;
  return typeof causeCode === "string" && causeCode.length > 0 ? (storedCause as IFailureCause) : undefined;
}

/**
 * The guidance for a stored failure cause: who fixes it, what happened, and the next action.
 *
 * @param failureCause - The cause the backend stored on the run.
 * @returns The guidance; a code this build does not know reads as stopped on Muggle AI's side.
 *
 * Output shape: `{ code: "site-unreachable", whoFixes: "Your site", summary: "The site did not load: …", nextAction: "Check that the site is up, …", facts: { host: "shop.example" } }`
 */
export function buildFailureGuidance(failureCause: IFailureCause): IFailureGuidance {
  const catalogEntry = isFailureCauseCode(failureCause.code)
    ? FAILURE_CAUSE_CATALOG[failureCause.code]
    : UNKNOWN_FAILURE_CAUSE_ENTRY;
  return {
    code: failureCause.code,
    ...(isFixOwner(failureCause.fixOwner) && { whoFixes: FIX_OWNER_LABELS[failureCause.fixOwner] }),
    summary: catalogEntry.summary,
    nextAction: catalogEntry.nextAction,
    ...(failureCause.facts && { facts: failureCause.facts }),
  };
}

/**
 * Map a run read or start response, adding `failureGuidance` beside the backend's `failureCause` when it stored one.
 *
 * @param response - The upstream response of a run read or start.
 * @returns The response data, unchanged when it carries no failure cause.
 */
export function mapRunResponseWithFailureGuidance(response: IUpstreamResponse): unknown {
  const runData = response.data;
  if (typeof runData !== "object" || runData === null || Array.isArray(runData)) {
    return runData;
  }
  const failureCause = readFailureCause(runData as Record<string, unknown>);
  if (failureCause === undefined) {
    return runData;
  }
  return { ...runData, [FAILURE_GUIDANCE_FIELD]: buildFailureGuidance(failureCause) };
}
