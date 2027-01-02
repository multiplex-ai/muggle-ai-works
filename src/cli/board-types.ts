/** Flags of `muggle board`. */
export interface BoardFlags {
  /** The component to open: list (default), graph, buckets or card. */
  view?: string;
  /** With `--view card`, the task the card shows. */
  task?: string;
  /** Open the board: a compact app window when a Chromium-family browser is installed, else the default browser. */
  open?: boolean;
  /** With `--open`, use a normal browser tab instead of an app window. */
  browserTab?: boolean;
  /** Stop the board that is running instead of starting one. */
  stop?: boolean;
  /** Minutes with no request before the board stops itself. */
  idleMinutes?: string;
  /** Serve a seeded sample home from a temp folder instead of this machine's sessions. */
  fixture?: boolean;
  /** A fixed port for `--fixture`, so a recorded browser test finds the same address. */
  port?: string;
  /** A fixed token for `--fixture`, so a recorded browser test opens the same address. */
  token?: string;
  /** Lets `--fixture` honour `--open`, which it otherwise refuses. */
  allowOpen?: boolean;
}

/** What `muggle board declare` records in a task's ledger. */
export enum DeclareKind {
  Task = "task",
  Milestone = "milestone",
  Spec = "spec",
  PullRequest = "pr",
  Join = "join",
  Parent = "parent",
}

/** Flags of `muggle board declare <kind>`. */
export interface BoardDeclareFlags {
  /** The declared task's ledger id; `declare task` generates one when unset. */
  task?: string;
  /** `declare task`: the goal the task exists for. */
  goal?: string;
  /** A milestone's or spec's title; a PR's defaults to its repo and number. */
  title?: string;
  /** The deliverable's state, from the states its kind allows. */
  state?: string;
  /** The deliverable itself: a PR or spec URL, or a file path. */
  url?: string;
  /** `declare task` / `declare parent`: the parent task's id, or `none` to unlink. */
  parent?: string;
  /** `declare task` / `declare join`: the session joining the task. */
  session?: string;
}
