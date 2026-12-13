import {
  InputRequestAnswerWayEnum,
  type IInputRequestPresentation,
  type IInputRequestView,
} from "../../local/services/input-request/input-request-types.js";
import type { IRunResult } from "../../local/types/run-result-storage-types.js";
import {
  INPUT_REQUEST_CHAT_INSTRUCTIONS,
  INPUT_REQUEST_CHAT_NEXT_STEP_SENTENCE,
  INPUT_REQUEST_HOST_FORM_NEXT_STEP_SENTENCE,
  INPUT_REQUEST_REPORT_HEADING,
  INPUT_REQUEST_SECRET_ENTRY_ASKS,
  INPUT_REQUEST_SECRET_ENTRY_FAILED_SENTENCE,
  INPUT_REQUEST_SECRET_ENTRY_NEXT_STEP_SENTENCE,
  INPUT_REQUEST_SECRET_ENTRY_RULE_SENTENCE,
} from "./input-request-report-constants.js";

function formatViewLines(view: IInputRequestView): string[] {
  const savedEntryList = view.savedEntries
    .map((savedEntry) => `${savedEntry.name} (${savedEntry.hint})`)
    .join(", ");
  return [
    `**Step ${view.stepNumber} asks (${view.kind}):** ${view.prompt}`,
    view.site !== undefined ? `**Site:** ${view.site}` : "",
    view.content !== undefined ? `**Content:** ${view.content}` : "",
    view.destination !== undefined ? `**Where:** ${view.destination}` : "",
    view.cardHint !== undefined ? `**Card:** ${view.cardHint}` : "",
    view.fieldNames.length > 0 ? `**Fields:** ${view.fieldNames.join(", ")}` : "",
    savedEntryList !== "" ? `**Saved entries:** ${savedEntryList}` : "",
    view.screenshotPath !== undefined ? `**Screenshot:** ${view.screenshotPath}` : "**Screenshot:** none",
  ];
}

function formatAnswerWayLines(presentation: IInputRequestPresentation): string[] {
  const { view } = presentation;
  switch (presentation.answerWay) {
    case InputRequestAnswerWayEnum.HostForm:
      return [`**Answered in the host's form:** ${presentation.outcomeLine ?? ""}`, INPUT_REQUEST_HOST_FORM_NEXT_STEP_SENTENCE];
    case InputRequestAnswerWayEnum.Chat:
      return [INPUT_REQUEST_CHAT_INSTRUCTIONS[view.kind] ?? "", INPUT_REQUEST_CHAT_NEXT_STEP_SENTENCE];
    case InputRequestAnswerWayEnum.SecretEntry: {
      if (presentation.entryUrl === undefined) {
        return [`**Muggle Works' secret entry did not open:** ${presentation.failureMessage ?? ""}`, INPUT_REQUEST_SECRET_ENTRY_FAILED_SENTENCE];
      }
      const linkSentence = presentation.isBrowserOpened
        ? `Muggle Works opened its secret entry in the person's browser: ${presentation.entryUrl}`
        : `Muggle Works' secret entry is ready; the person opens it in their browser: ${presentation.entryUrl}`;
      return [
        linkSentence,
        `Tell the person to give ${INPUT_REQUEST_SECRET_ENTRY_ASKS[view.kind] ?? "the values"} there, and show them this link.`,
        INPUT_REQUEST_SECRET_ENTRY_RULE_SENTENCE,
        INPUT_REQUEST_SECRET_ENTRY_NEXT_STEP_SENTENCE,
      ];
    }
  }
}

/**
 * Format the report of a run that waits at an input request, as Works presented it: the request word for word with
 * its details and screenshot, then how the person answers it. Values never appear; a secret request shows field names,
 * saved entries by name and hint, and the secret entry's link.
 *
 * @param params.runResult - The stored run.
 * @param params.presentation - How Works presented the request.
 * @returns The report.
 *
 * Output shape: `## Local run waiting for the person's answer\n\n**Run ID:** …\n**Step 3 asks (account):** Sign in to x.com\n…\nMuggle Works opened its secret entry in the person's browser: http://127.0.0.1:…`
 */
export function formatInputRequestReport(params: {
  runResult: IRunResult;
  presentation: IInputRequestPresentation;
}): string {
  const { runResult, presentation } = params;
  const requestLines = [
    `**Run ID:** ${runResult.id}`,
    runResult.testScriptId ? `**Test Script ID:** ${runResult.testScriptId}` : "",
    `**Status:** ${runResult.status}`,
    runResult.viewUrl ? `**View URL:** ${runResult.viewUrl}` : "",
    ...formatViewLines(presentation.view),
  ];
  return [
    INPUT_REQUEST_REPORT_HEADING,
    requestLines.filter(Boolean).join("\n"),
    formatAnswerWayLines(presentation).filter(Boolean).join("\n"),
  ].join("\n\n");
}
