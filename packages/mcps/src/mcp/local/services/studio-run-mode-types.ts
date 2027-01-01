/** What Studio is launched to do: its first command-line argument. */
export enum StudioRunModeEnum {
  /** Generates a script, or scans a site. */
  Explore = "explore",
  /** Replays a script. */
  Engine = "engine",
  /** Runs a job on this Mac's iOS simulator. */
  IosRun = "ios-run",
}
