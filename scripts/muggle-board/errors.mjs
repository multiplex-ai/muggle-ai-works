// What the page says when the board refuses a change: keyed on the refusal's code, filled from its facts.

const PAGE_ERROR_TEXT = {
  "name-missing": () => "Give it a name first.",
  "name-too-long": (facts) => `Names can be up to ${facts.maxLength} characters.`,
  "color-invalid": () => "Pick a color from the swatch.",
  "bucket-exists": () => "That bucket exists already.",
  "bucket-not-found": () => "That bucket is gone; the board has refreshed.",
  "unsorted-not-deletable": () => "Unsorted stays; it holds every task you have not sorted.",
  "position-invalid": () => "That spot could not be saved; try dropping it again.",
  "own-parent": () => "A task cannot sit under itself.",
  "task-not-found": () => "That task is gone; the board has refreshed.",
  "link-cycle": () => "That would put the task under one of its own sub-tasks.",
  "token-required": () => "This window lost its access. Run muggle board --open to get a new address.",
  internal: () => "Something went wrong on the board's side; its terminal shows what.",
};

/** The board's coded refusal carried by a failed call. */
export class BoardRequestError extends Error {
  constructor(code, facts, status) {
    super(code);
    this.code = code;
    this.facts = facts ?? {};
    this.status = status;
  }
}

/** The sentence the page shows for a failed call: mapped from the refusal's code, never from message text. */
export function pageTextOf(error) {
  if (error instanceof BoardRequestError) {
    const text = PAGE_ERROR_TEXT[error.code];
    return text === undefined ? `The board refused that change (${error.code}).` : text(error.facts);
  }
  return "The board is not answering. If it stopped, run muggle board --open to start it again.";
}
