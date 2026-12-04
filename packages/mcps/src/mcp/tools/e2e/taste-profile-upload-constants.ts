/**
 * Constants for the taste profile upload tool.
 */

/** HTTP status the backend refuses an invalid taste profile with. */
export const TASTE_PROFILE_INVALID_STATUS_CODE = 400;

/** The field path the backend's refusal names when it does not know a preference's discipline. */
export const TASTE_REJECTED_DISCIPLINE_PATTERN = /preferences\.\d+\.discipline:/i;
