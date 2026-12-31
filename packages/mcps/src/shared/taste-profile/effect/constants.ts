/**
 * Constants for taste effect.
 */

/** Directory under the taste directory holding effect data and comparison reports; never uploaded. */
export const TASTE_EFFECT_DIR_NAME = "effect";

/** Append-only JSONL of applications. */
export const TASTE_APPLICATIONS_FILE_NAME = "applications.jsonl";

/** Append-only JSONL of comparison results. */
export const TASTE_COMPARISONS_FILE_NAME = "comparisons.jsonl";

/** Directory under the effect directory holding one dated report per comparison. */
export const TASTE_COMPARISON_REPORTS_DIR_NAME = "reports";

/** Length of the window the effect summary counts applications and repeat corrections over, compared with the one before. */
export const TASTE_EFFECT_WINDOW_DAYS = 14;

/** Most situations one comparison runs, across every preference. */
export const TASTE_COMPARISON_SITUATION_CEILING = 60;

/** Most situations one comparison builds for each preference. */
export const TASTE_COMPARISON_SITUATIONS_PER_PREFERENCE = 3;

/** Preferences a comparison picks by default: those with the most support, plus every one not taking hold. */
export const TASTE_COMPARISON_DEFAULT_PREFERENCE_COUNT = 20;

/** Milliseconds in a day, for the effect windows. */
export const TASTE_EFFECT_DAY_MS = 24 * 60 * 60 * 1000;

/** Fewest first judgments in the window before a preference violated at most of them is marked as not taking hold. */
export const TASTE_FIRST_JUDGMENT_MIN_COUNT = 3;

/** Key the artifact check summary files an application under when it names no artifact discipline. */
export const TASTE_UNKNOWN_ARTIFACT_DISCIPLINE = "unknown";
