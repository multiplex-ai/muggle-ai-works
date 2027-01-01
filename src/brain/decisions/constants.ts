/** Where proposals are kept in the Muggle home directory, outside the slots, which a teardown deletes. */
export const PROPOSALS_PATH_SEGMENTS = ["muggle-do", "brain-proposals.json"] as const;

/** How long a write waits for another process writing the proposals. */
export const PROPOSALS_LOCK_WAIT_MS = 5_000;

/** Slot `state.md` line naming the design's path in a git brain. */
export const BRAIN_DESIGN_LINE = /^[ \t]*(?:[-*][ \t]+)?Brain design:[ \t]*`?([^`\r\n]+?)`?[ \t]*$/m;

/** Slot `state.md` line naming a git brain. */
export const GIT_BRAIN_LINE = /^[ \t]*(?:[-*][ \t]+)?(?:\*\*)?Brain:(?:\*\*)?[ \t]*git[ \t]/m;

/** A `Design:` value recording that the design's pull request was merged. */
export const MERGED_DESIGN_VALUE = /^finalized\b.*\bmerged\b/;

/** Heading of a design's decisions. */
export const DECISIONS_HEADING = /^(?:key |design )?decisions\b/i;

/** A line naming the decision this one replaces, with what precedes the value and the value. */
export const REPLACES_LINE = /^([ \t>*_-]*Replaces[ \t*_]*:[ \t*_]*)(\S.*)$/im;

/** A document's status line, with what precedes the value and the value. */
export const STATUS_LINE = /^([ \t>*_-]*Status[ \t*_]*:[ \t*_]*)(.*)$/i;

/** The value that marks a design as built. */
export const IMPLEMENTED_STATUS = "Implemented";

/** Longest file name given to an entry, before its extension. */
export const MAX_ENTRY_NAME_LENGTH = 60;
