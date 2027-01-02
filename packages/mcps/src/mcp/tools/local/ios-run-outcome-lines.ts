import { IOS_RUN_LOCAL_ONLY_SENTENCE } from "../../local/services/ios-run-wording-constants.js";
import { describeInconclusiveIosRun, formatIosAppLabel } from "../../local/services/ios-run-wording.js";
import type { IIosRunResult } from "../../local/types/run-result-storage-types.js";
import { IOS_RUN_VERDICT_LABELS } from "./ios-run-outcome-lines-constants.js";

/** The report lines of a local iOS run: what it drove, how it ended and that it stays on this Mac. */
export function formatIosRunOutcomeLines(iosRun: IIosRunResult): string[] {
  const studioResult = iosRun.studioReturnedResult;
  const inconclusiveSentence = describeInconclusiveIosRun(iosRun);
  const verdict = studioResult?.verdict;
  return [
    `**Test:** ${iosRun.title}`,
    `**App:** ${formatIosAppLabel(iosRun)}`,
    inconclusiveSentence ? `**Inconclusive:** ${inconclusiveSentence}` : "",
    // Studio's headline and summary describe the app, so a run that judged nothing shows neither.
    ...(studioResult && verdict
      ? [
          `**Verdict:** ${IOS_RUN_VERDICT_LABELS[verdict]} (${verdict})`,
          `**Result:** ${studioResult.headline}`,
          `**Summary:** ${studioResult.summary}`,
        ]
      : []),
    studioResult?.evidence ? `**Evidence:** ${studioResult.evidence}` : "",
    `**Where:** ${IOS_RUN_LOCAL_ONLY_SENTENCE}`,
  ].filter(Boolean);
}
