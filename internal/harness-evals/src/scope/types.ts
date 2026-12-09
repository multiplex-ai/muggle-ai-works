import type { ConfigFormat } from "../../../../packages/mcps/src/shared/hosts/types.js";

/** The runs a changed path pulls into the plan. */
export enum ScopeTarget {
  /** Install, for every harness whose config Works writes. */
  InstallEveryConfigFileHarness = "install-every-config-file-harness",
  /** Install, for every harness whose config is in the rule's `configFormat`. */
  InstallHarnessesOfFormat = "install-harnesses-of-format",
  /** Every level the `host` captured from the path supports. */
  EveryLevelOfDriverHost = "every-level-of-driver-host",
  /** Use, in every Use harness, limited to scenarios targeting the `skill` captured from the path. */
  UseScenariosOfSkill = "use-scenarios-of-skill",
  /** Load and Use, for every harness that runs them. */
  LoadAndUseEveryHarness = "load-and-use-every-harness",
  /** Every harness at every level it runs. */
  Everything = "everything",
}

/** One row of the scope table: changed paths it matches, and the runs they pull in. */
export interface IScopeRule {
  /** Matched against a repository-relative, forward-slash path; named groups `host` and `skill` feed the target. */
  pathPattern: RegExp;
  target: ScopeTarget;
  /** Set only for `ScopeTarget.InstallHarnessesOfFormat`. */
  configFormat?: ConfigFormat;
}

/** Options of a scope resolution. */
export interface IScopeOptions {
  /** Bypass the table and run everything: the nightly run, a manual dispatch or the `run-full-eval` label. */
  isFullRun: boolean;
}

/** Arguments of the scope CLI. */
export interface IScopeCliArgs {
  /** Git ref to diff `HEAD` against; absent reads changed paths from stdin. */
  baseRef?: string;
  isFullRun: boolean;
  planPath: string;
  /** Markdown summary destination; absent appends to `$GITHUB_STEP_SUMMARY` when set. */
  summaryPath?: string;
}
