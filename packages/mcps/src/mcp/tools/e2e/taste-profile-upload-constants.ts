/**
 * Constants for the taste profile upload tool.
 */

/** HTTP status the backend refuses an invalid taste profile with. */
export const TASTE_PROFILE_INVALID_STATUS_CODE = 400;

/**
 * The field path the backend's refusal names when it does not know a preference's discipline: the project id
 * (absent for the user section), then the preference's index.
 */
export const TASTE_REJECTED_DISCIPLINE_PATTERN = /(?:userSection|projectSections\.(.+?))\.preferences\.(\d+)\.discipline:/i;

/**
 * What a backend that still counts evidence and examples against the allowance says when it refuses an upload for size;
 * the client then resends with less of them.
 */
export const TASTE_REJECTED_SIZE_PATTERN = /allowance must total at most \d+ characters/i;
