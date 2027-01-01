import type { CommandOptions } from "../../types.js";
import type { ControlPlaneDeps } from "../types.js";

/** One program the fixture's fake edges were asked to run; none is ever started. */
export interface FixtureCommandCall {
  executable: string;
  args: string[];
  options?: CommandOptions;
}

/** What the fixture's fake scheduler holds, in place of the OS scheduler's entry. */
export interface FixtureSchedulerState {
  isInstalled: boolean;
}

/** A seeded fixture: the control plane's edges over it, where it lives, and every fake program call it took. */
export interface FixtureControlPlane {
  deps: ControlPlaneDeps;
  /** The fixture's folder under the OS temp dir; every path the fixture touches lies inside it. */
  fixtureDir: string;
  /** The fake home inside it, holding the fixture's Claude, Codex and Muggle folders. */
  homeDir: string;
  commandCalls: FixtureCommandCall[];
  /** Service loops the fake launcher was asked to start, by pull request URL. */
  launchedLoopUrls: string[];
}
