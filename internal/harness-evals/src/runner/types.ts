/** Arguments every harness eval entry point takes. */
export interface IHarnessRunArgs {
  hostIds: string[];
  /** Plan file from the scope resolver; its entries at the runner's level name the harnesses. */
  planPath?: string;
  reportPath: string;
  /** Fail, rather than skip or fall back, when a harness's CLI is not installed (CI). */
  isHarnessCliRequired: boolean;
  /** Use only: repetitions per scenario. */
  reps?: number;
}

/** What an entry point accepts beyond the shared flags, and its defaults. */
export interface IHarnessRunArgsSpec {
  usage: string;
  defaultReportPath: string;
  /** Present when the runner takes `--reps`: its default. */
  defaultReps?: number;
}
