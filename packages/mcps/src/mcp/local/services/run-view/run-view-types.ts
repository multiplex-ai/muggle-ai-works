/**
 * One step of a run, paired with the frame it produced.
 */
export interface IRunViewStep {
  /** Zero-based position in the action script. */
  index: number;

  /** Operation the agent performed, e.g. "navigate", "click", "captureInfo". */
  action: string;

  /** The agent's own one-line account of why it took this step. */
  explanation: string;

  /** Absolute path to this step's screenshot, or null when the run recorded none. */
  screenshotPath: string | null;

  /** Target of a navigate step, when the operation carried one. */
  url: string | null;
}

/** What the viewer adds for a local iOS run. */
export interface IRunViewIos {
  /** The app and device, e.g. `Shop.app (com.example.shop) on iPhone 17`. */
  appLabel: string;

  /** Why the run judged nothing and what to do next; absent for any other outcome. */
  inconclusiveSentence?: string;
}

/**
 * A run as the viewer presents it: what the agent did, beside what it concluded.
 */
export interface IRunView {
  /** Run id, as named by its session directory. */
  runId: string;

  /** Absolute path to the session directory the run was read from. */
  sessionPath: string;

  /** Test case title the run was generated or replayed for, when recorded. */
  title: string | null;

  /**
   * Outcome the run storage recorded, or null when it recorded none. Deliberately not the action
   * script's own `status` field, which describes the script and reads "active" for a failed run.
   */
  status: string | null;

  /** The run's closing verdict — the claim the steps below should be read against. */
  verdict: string | null;

  /** The run's page on the dashboard of the lane that published it, or null for an unpublished run. */
  viewUrl: string | null;

  /** Steps in execution order. */
  steps: IRunViewStep[];

  /** How many screenshots the session holds, which exceeds the step count. */
  screenshotCount: number;

  /** Present only for a local iOS run. */
  ios?: IRunViewIos;
}
