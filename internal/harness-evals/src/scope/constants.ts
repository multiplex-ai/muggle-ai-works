import { ConfigFormat } from "../../../../packages/mcps/src/shared/hosts/types.js";
import { ScopeTarget } from "./types.js";
import type { IScopeRule } from "./types.js";

/**
 * The only map from changed paths to harness eval runs. A path takes the first rule it matches; a path no rule
 * matches pulls nothing in. Jobs never filter on paths themselves, so a required job always reports.
 */
export const SCOPE_RULES: readonly IScopeRule[] = [
  { pathPattern: /^internal\/harness-evals\/src\/drivers\/(?<host>[^/]+)\//, target: ScopeTarget.EveryLevelOfDriverHost },
  { pathPattern: /^internal\/harness-evals\//, target: ScopeTarget.Everything },
  { pathPattern: /^\.github\/(workflows\/harness-eval\.yml$|actions\/resolve-harness-eval-scope\/)/, target: ScopeTarget.Everything },
  {
    pathPattern: /^packages\/mcps\/src\/shared\/hosts\/host-config-toml\.ts$/,
    target: ScopeTarget.InstallHarnessesOfFormat,
    configFormat: ConfigFormat.Toml,
  },
  {
    pathPattern: /^packages\/mcps\/src\/shared\/hosts\/(constants|types|host-catalog|host-config-writer)\.ts$/,
    target: ScopeTarget.InstallEveryConfigFileHarness,
  },
  { pathPattern: /^src\/cli\/host(-constants|-types)?\.ts$/, target: ScopeTarget.InstallEveryConfigFileHarness },
  { pathPattern: /^plugin\/skills\/(?<skill>[^/]+)\//, target: ScopeTarget.UseScenariosOfSkill },
  { pathPattern: /^src\/server\/eval-recording\//, target: ScopeTarget.Everything },
  { pathPattern: /^src\/(server\/(skill-resources\/|mcp-server\.ts$)|cli\/serve\.ts$)/, target: ScopeTarget.LoadAndUseEveryHarness },
];

/** Reason every run of a full plan carries. */
export const FULL_RUN_REASON = "full run (nightly, manual dispatch or the run-full-eval label)";

/** Why an empty plan runs nothing. */
export const SCOPED_OUT_REASON = "scoped out: no change affects harness evals";

/** Heading of the plan's run summary. */
export const PLAN_SUMMARY_HEADING = "### Harness eval plan";

/** Changed paths the summary names per run; the plan JSON keeps them all. */
export const SUMMARY_REASONS_PER_RUN = 3;

/** Step output naming the levels a plan has runs at, comma-separated. */
export const PLAN_LEVELS_OUTPUT_NAME = "levels";

/** Plan file the scope CLI writes when `--out` is not given. */
export const DEFAULT_PLAN_PATH = "harness-eval-plan.json";
