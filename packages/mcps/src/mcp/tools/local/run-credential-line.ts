import { UserHandoverOutcomeEnum, UserHandoverStateEnum } from "../../local/services/studio-user-handover-types.js";
import { CredentialFailureCode } from "../../local/types/enums.js";
import type { IRunResult } from "../../local/types/run-result-storage-types.js";
import {
  CREDENTIAL_FAILURE_NEXT_ACTIONS,
  CREDENTIAL_FAILURE_PROBLEMS,
  CREDENTIAL_LINE_LABEL,
  CREDENTIAL_REQUEST_NEXT_ACTION,
  CREDENTIAL_REQUEST_WORDING,
  CREDENTIAL_UNNAMED_SITE,
} from "./run-credential-line-constants.js";
import { resolveLocalRunFailureFacts } from "./run-failure-facts.js";

interface ISummaryFailureReason {
  text: string;
  code: CredentialFailureCode;
}

function isCredentialFailureCode(candidate: unknown): candidate is CredentialFailureCode {
  return (Object.values(CredentialFailureCode) as unknown[]).includes(candidate);
}

function readSummaryCredentialFailure(studioReturnedResult: unknown): ISummaryFailureReason | undefined {
  const summaryStep = (studioReturnedResult as { summaryStep?: unknown } | null | undefined)?.summaryStep as
    | { structuredSummary?: { failure?: { reason?: { text?: unknown; type?: unknown } } | null } }
    | undefined;
  const reason = summaryStep?.structuredSummary?.failure?.reason;
  if (!isCredentialFailureCode(reason?.type)) return undefined;
  return { code: reason.type, text: typeof reason.text === "string" ? reason.text.trim() : "" };
}

function formatNotInteractiveRequestLine(storedRunResult: IRunResult): string {
  const userHandover = storedRunResult.userHandover;
  if (
    userHandover?.state !== UserHandoverStateEnum.Ended ||
    userHandover.outcome !== UserHandoverOutcomeEnum.NotInteractive ||
    userHandover.inputRequest === undefined
  ) {
    return "";
  }
  const requestWording = CREDENTIAL_REQUEST_WORDING[userHandover.inputRequest.kind];
  if (requestWording === undefined) return "";
  const site = userHandover.inputRequest.site?.trim() || CREDENTIAL_UNNAMED_SITE;
  return `${CREDENTIAL_LINE_LABEL} Step ${userHandover.stepNumber} needs ${requestWording.needed} for ${site}: ${requestWording.missing} (${CredentialFailureCode.NeedsAccount}). ${CREDENTIAL_REQUEST_NEXT_ACTION}`;
}

function formatSummaryCredentialLine(storedRunResult: IRunResult): string {
  const credentialFailure = readSummaryCredentialFailure(storedRunResult.studioReturnedResult);
  if (credentialFailure === undefined) return "";
  const { failedStepIndex } = resolveLocalRunFailureFacts(storedRunResult);
  const problem = CREDENTIAL_FAILURE_PROBLEMS[credentialFailure.code];
  const whatWentWrong =
    failedStepIndex === undefined
      ? `${problem.charAt(0).toUpperCase()}${problem.slice(1)}`
      : `Step ${failedStepIndex + 1}: ${problem}`;
  const reasonSentence = credentialFailure.text ? ` ${credentialFailure.text.replace(/[.!?]+$/, "")}.` : "";
  return `${CREDENTIAL_LINE_LABEL} ${whatWentWrong} (${credentialFailure.code}).${reasonSentence} ${CREDENTIAL_FAILURE_NEXT_ACTIONS[credentialFailure.code]}`;
}

/**
 * Format the report line of a stored run that could not sign in: an account or card step a run that is not interactive
 * could not ask for, or the typed credential reason Studio's summary gave. It names the step and the site, says whether
 * the credentials were missing or rejected with the typed code, and gives the calling agent's next action.
 *
 * @param storedRunResult - The stored run.
 * @returns The line, or an empty string when the run did not fail on credentials.
 *
 * Output shape: `**Credentials:** Step 4 needs an account for app.example.com: no account was given (needs_account). Attach one to the project as a secret or secret group and rerun, or rerun interactively with muggle-browser-task to enter it yourself.`
 */
export function formatRunCredentialLine(storedRunResult: IRunResult): string {
  if (storedRunResult.status === "passed") return "";
  return formatNotInteractiveRequestLine(storedRunResult) || formatSummaryCredentialLine(storedRunResult);
}
