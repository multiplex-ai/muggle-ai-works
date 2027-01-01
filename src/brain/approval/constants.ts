/** Slot file recording where its design was filed. */
export const APPROVAL_RECORD_FILE_NAME = "brain-approval.json";

/** Slot file holding the design. */
export const DESIGN_FILE_NAME = "design.md";

/** How long one command waits for another working on the same slot. */
export const APPROVAL_LOCK_WAIT_MS = 5_000;

/** Time between looks at a filed document. */
export const DOCUMENT_POLL_MS = 5_000;

/** Time between tries at a brain out of reach; each may contact a git host. */
export const BRAIN_POLL_MS = 60_000;

/** Wait used when the preference cannot be read. */
export const DEFAULT_WAIT_MS = 7 * 24 * 60 * 60_000;

/** Most names tried when earlier documents hold the first. */
export const MAX_NAME_ATTEMPTS = 20;

/** Characters kept in a document's name; runs of others become one hyphen. */
export const NAME_SEPARATORS = /[^\p{L}\p{M}\p{N}_]+/gu;

/** The line before an approval box, invisible when the document is rendered. */
export const BOX_MARKER_LINE = /^\s*<!--\s*muggle-approval\s+([\w-]+)\s*-->\s*$/;

/** A Markdown checkbox, with its mark. */
export const CHECKBOX_LINE = /^\s*[-*+]\s+\[([ xX])\](?:\s|$)/;

/** What the customer reads beside the box. */
export const APPROVAL_BOX_TEXT = "**Approve this design.** Ticking this box starts the build.";

/** A slot's `Design:` line, with what precedes its value and the value. */
export const DESIGN_LINE = /^(\s*(?:[-*]\s+)?(?:\*\*)?Design:(?:\*\*)?\s*)(\S.*)$/;

/** A slot's `Brain:` line, with the location. */
export const BRAIN_LINE = /^\s*(?:[-*]\s+)?(?:\*\*)?Brain:(?:\*\*)?\s*(?:folder|git)\s+(.+?)\s+\((?:ready|unreachable|unconfirmed)\)\s*$/m;

/** Starts of the `Design:` values this folder reads and writes. */
export const PENDING_IN_BRAIN_VALUE = "pending — brain";
export const APPROVED_IN_BRAIN_VALUE = "finalized — approved in the brain";
export const REJECTED_VALUE = "rejected";
