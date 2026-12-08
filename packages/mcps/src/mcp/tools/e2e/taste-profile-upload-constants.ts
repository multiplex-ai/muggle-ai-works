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
