/** Flags of `muggle decision post`, as Commander hands them over. */
export interface DecisionPostFlags {
  /** The slot dir under ~/.muggle-ai/muggle-do/sessions, absolute. */
  slot: string;
  /** `<owner>/<repo>`. */
  repo: string;
  pr: string;
  id: string;
  question: string;
  /** Every `--option`, in order; option 1 first. */
  option: string[];
  /** The 1-based option taken when nobody answers. */
  default?: string;
  /** How long to wait before taking the default, e.g. `24h`. */
  defaultAfter?: string;
  /** The directive dispatched once answered. */
  blocks: string;
  /** `chat`, `pr`, `spec` or `ticket`: ask there instead of in the channel the preferences resolve to. */
  channel?: string;
  /** Why an open spec decision is re-posted under `--channel pr`, e.g. after its push failed. */
  fallbackReason?: string;
  /** Every `--thread`: the review comments whose threads get a copy of the decision. */
  thread?: string[];
}

/** Flags of `muggle decision read`. */
export interface DecisionReadFlags {
  slot: string;
  repo: string;
  pr: string;
  /** Read only this decision; all of the PR's when absent. */
  id?: string;
}
