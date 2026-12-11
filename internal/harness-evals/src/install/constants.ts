import { MUGGLE_SERVER_NAME } from "../../../../packages/mcps/src/shared/hosts/constants.js";
import type { IMuggleServerCommand } from "../../../../packages/mcps/src/shared/hosts/types.js";

/** Name of the server the eval seeds into each config before Works installs; Works must never touch it. */
export const FOREIGN_SERVER_NAME = "foreign-server";

/** The servers an Install run looks for when it reads a config back. */
export const EVALUATED_SERVER_NAMES: readonly string[] = [MUGGLE_SERVER_NAME, FOREIGN_SERVER_NAME];

/** Command of the seeded foreign server: one every machine has, so a harness that probes it gets a clean exit. */
export const FOREIGN_SERVER_COMMAND: IMuggleServerCommand = { command: "node", args: ["--version"], env: {} };

/** Comment the eval seeds at the top of a TOML config; an edit that drops it is not byte-preserving. */
export const SEEDED_TOML_COMMENT = "# Seeded by the harness install eval: Works must keep this line.";

/** Prefix of each harness's throwaway home directory. */
export const ISOLATED_HOME_PREFIX = "muggle-harness-eval-";

/** Ceiling for one `muggle host` command. */
export const MUGGLE_CLI_TIMEOUT_MS = 60_000;

/** Ceiling for one harness `mcp list`, which may try to start every configured server. */
export const HARNESS_VALIDATOR_TIMEOUT_MS = 120_000;

/** Most a child process may print before it is cut off. */
export const COMMAND_OUTPUT_MAX_BYTES = 64 * 1024 * 1024;

/** Report file the Install eval writes when `--report` is not given. */
export const DEFAULT_INSTALL_REPORT_PATH = "harness-install-eval-report.json";

/** Printed when the Install eval entry point gets arguments it cannot use. */
export const INSTALL_RUN_USAGE = "Usage: run.ts (--hosts <id...> | --plan <plan.json>) [--report <report.json>] [--require-harness-cli]";

/** Printed when the harness CLI installer gets arguments it cannot use. */
export const INSTALL_HARNESS_CLIS_USAGE = "Usage: install-harness-clis.ts --plan <plan.json> [--level install|load|use]";

/** Built CLI path below the repository root. */
export const MUGGLE_CLI_RELATIVE_SEGMENTS: readonly string[] = ["bin", "muggle.js"];
