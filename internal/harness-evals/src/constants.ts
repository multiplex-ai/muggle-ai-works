import { EvalLevel } from "./types.js";

/** Placeholder in a validator's listed-server pattern that stands for the escaped server name. */
export const LISTED_SERVER_PLACEHOLDER = "{server}";

/**
 * Matches a server name standing alone on an `mcp list` line (`✓ muggle: muggle serve`, `• muggle  stdio`),
 * never inside a path or a longer name.
 */
export const STANDALONE_SERVER_NAME_PATTERN = `(?:^|[^\\w./\\\\-])${LISTED_SERVER_PLACEHOLDER}(?=:|\\s|$)`;

/** A CLI harness that can list its servers and run headless: every level. */
export const EVERY_EVAL_LEVEL: readonly EvalLevel[] = [EvalLevel.Install, EvalLevel.Load, EvalLevel.Use];

/** A CLI harness without a server-status command: its Load is proven by Use. */
export const INSTALL_AND_USE_LEVELS: readonly EvalLevel[] = [EvalLevel.Install, EvalLevel.Use];

/** An editor-only harness the evals cannot drive headless. */
export const INSTALL_LEVEL_ONLY: readonly EvalLevel[] = [EvalLevel.Install];
