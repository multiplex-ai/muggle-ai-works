/**
 * Repeat corrections: corrective signals about a preference that already existed when they were given.
 */

import { TASTE_CORRECTIVE_SIGNAL_KINDS } from "./constants.js";
import { TastePolarity, TasteSignalKind, type ITasteSignal, type TasteRepeatCorrectionsByDay } from "./types.js";

/**
 * UTC day of an ISO-8601 time.
 * @param isoTime - The time.
 * @returns `YYYY-MM-DD`.
 */
export function toTasteCorrectionDay(isoTime: string): string {
  return new Date(isoTime).toISOString().slice(0, 10);
}

/**
 * Whether a signal corrects the agent: a review comment, E2E feedback, or a chat rejection. An approval that restates
 * a preference is not a correction.
 * @param signal - The signal's kind and polarity.
 * @returns True for a corrective signal.
 */
export function isCorrectiveTasteSignal(signal: Pick<ITasteSignal, "kind" | "polarity">): boolean {
  if (signal.kind === TasteSignalKind.ChatChoice) {
    return signal.polarity === TastePolarity.Rejected;
  }
  return TASTE_CORRECTIVE_SIGNAL_KINDS.includes(signal.kind);
}

/**
 * Whether a signal supporting a preference is a repeat correction of it.
 * @param signal - The supporting signal.
 * @param firstSeenAt - When the preference first appeared.
 * @returns True when the signal is corrective and was recorded after the preference existed.
 */
export function isRepeatCorrection(
  signal: Pick<ITasteSignal, "kind" | "polarity" | "recordedAt">,
  firstSeenAt: string,
): boolean {
  return isCorrectiveTasteSignal(signal) && Date.parse(signal.recordedAt) > Date.parse(firstSeenAt);
}

/**
 * Repeat corrections per day among some supporting signals.
 * @param supportingSignals - Signals a build attributed to one preference.
 * @param firstSeenAt - When the preference first appeared.
 * @returns Count per UTC day; days without one are absent.
 */
export function countRepeatCorrectionsByDay(
  supportingSignals: readonly Pick<ITasteSignal, "kind" | "polarity" | "recordedAt">[],
  firstSeenAt: string,
): TasteRepeatCorrectionsByDay {
  const correctionsByDay: TasteRepeatCorrectionsByDay = {};
  for (const supportingSignal of supportingSignals) {
    if (isRepeatCorrection(supportingSignal, firstSeenAt)) {
      const correctionDay = toTasteCorrectionDay(supportingSignal.recordedAt);
      correctionsByDay[correctionDay] = (correctionsByDay[correctionDay] ?? 0) + 1;
    }
  }
  return correctionsByDay;
}

/**
 * Combine two counts of the same preference's repeat corrections. Each day keeps the larger count, so a build that
 * saw fewer signals than an earlier one never lowers a count.
 * @param leftCorrections - One count per day.
 * @param rightCorrections - The other.
 * @returns Per day, the larger of the two.
 */
export function mergeRepeatCorrectionsByDay(
  leftCorrections: TasteRepeatCorrectionsByDay | undefined,
  rightCorrections: TasteRepeatCorrectionsByDay | undefined,
): TasteRepeatCorrectionsByDay {
  const mergedCorrections: TasteRepeatCorrectionsByDay = { ...(leftCorrections ?? {}) };
  for (const [correctionDay, correctionCount] of Object.entries(rightCorrections ?? {})) {
    mergedCorrections[correctionDay] = Math.max(mergedCorrections[correctionDay] ?? 0, correctionCount);
  }
  return mergedCorrections;
}

/**
 * The repeat corrections given on days after a given day, such as the day a row entered the profile.
 * @param correctionsByDay - Count per UTC day.
 * @param afterDay - `YYYY-MM-DD`; omit to keep every day.
 * @returns The count per day for the later days only.
 */
export function selectRepeatCorrectionsAfterDay(
  correctionsByDay: TasteRepeatCorrectionsByDay | undefined,
  afterDay?: string,
): TasteRepeatCorrectionsByDay {
  return Object.fromEntries(
    Object.entries(correctionsByDay ?? {}).filter(([correctionDay]) => afterDay === undefined || correctionDay > afterDay),
  );
}

/**
 * Repeat corrections in a span of days.
 * @param correctionsByDay - Count per UTC day.
 * @param fromDay - First day counted, `YYYY-MM-DD`; omit to count from the start.
 * @param toDay - Last day counted, `YYYY-MM-DD`; omit to count to the end.
 * @returns The total.
 */
export function sumRepeatCorrections(
  correctionsByDay: TasteRepeatCorrectionsByDay | undefined,
  fromDay?: string,
  toDay?: string,
): number {
  return Object.entries(correctionsByDay ?? {})
    .filter(([correctionDay]) => (fromDay === undefined || correctionDay >= fromDay) && (toDay === undefined || correctionDay <= toDay))
    .reduce((correctionTotal, [, correctionCount]) => correctionTotal + correctionCount, 0);
}
