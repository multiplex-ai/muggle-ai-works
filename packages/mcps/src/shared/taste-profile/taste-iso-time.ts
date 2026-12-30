/**
 * Comparisons of ISO-8601 times shared by the profile's folds, backfills and stamps.
 */

/**
 * Whether a value is a parseable ISO-8601 time.
 * @param candidate - The value to inspect.
 * @returns True for a string `Date.parse` reads.
 */
export function isIsoTime(candidate: unknown): candidate is string {
  return typeof candidate === "string" && !Number.isNaN(Date.parse(candidate));
}

/**
 * The later of two times; the left one on a tie.
 * @param leftTime - An ISO-8601 time.
 * @param rightTime - An ISO-8601 time.
 * @returns The later time, as given.
 */
export function laterIsoTime(leftTime: string, rightTime: string): string {
  return Date.parse(leftTime) >= Date.parse(rightTime) ? leftTime : rightTime;
}

/**
 * The earlier of two times, either of which may be absent.
 * @param leftTime - An ISO-8601 time, or undefined.
 * @param rightTime - An ISO-8601 time, or undefined.
 * @returns The earlier time, the one present, or undefined when neither is.
 */
export function earlierIsoTime(leftTime: string | undefined, rightTime: string | undefined): string | undefined {
  if (leftTime === undefined || rightTime === undefined) {
    return leftTime ?? rightTime;
  }
  return Date.parse(leftTime) <= Date.parse(rightTime) ? leftTime : rightTime;
}

/**
 * The earliest parseable time among some candidates.
 * @param candidateTimes - Times in any order; absent and unparseable ones are skipped.
 * @returns The earliest, or undefined when none parses.
 */
export function earliestIsoTime(candidateTimes: readonly (string | undefined)[]): string | undefined {
  return candidateTimes.filter(isIsoTime).reduce<string | undefined>(earlierIsoTime, undefined);
}

/**
 * The latest parseable time among some candidates.
 * @param candidateTimes - Times in any order; absent and unparseable ones are skipped.
 * @returns The latest, or undefined when none parses.
 */
export function latestIsoTime(candidateTimes: readonly (string | undefined)[]): string | undefined {
  return candidateTimes
    .filter(isIsoTime)
    .reduce<string | undefined>(
      (latestTime, candidateTime) => (latestTime === undefined ? candidateTime : laterIsoTime(latestTime, candidateTime)),
      undefined,
    );
}
