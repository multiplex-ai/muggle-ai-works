"""Constants for launching routing-eval sessions through the TypeScript `harness-run` command."""

from pathlib import Path

CHECKOUT_ROOT = Path(__file__).resolve().parents[2]

TSX_CLI = CHECKOUT_ROOT / "node_modules" / "tsx" / "dist" / "cli.mjs"

HARNESS_RUN_SCRIPT = CHECKOUT_ROOT / "internal" / "harness-evals" / "src" / "harness-run" / "run.ts"

#: The variable naming the node executable that runs harness-run.
NODE_ENV = "NODE"

DEFAULT_NODE = "node"

# Two turns, because a realistic query spends the first one orienting (`git
# status`, `ls`) and only routes on the second; a one-turn cap ends the session
# before the route ever reaches the stream.
SESSION_MAX_TURNS = 2

# harness-run kills the session at --timeout-ms itself; this backstop only ends
# a harness-run that hangs past its own deadline, so it leaves room for the kill
# and the closing event.
SAFETY_TIMEOUT_MARGIN_SECONDS = 30

MILLISECONDS_PER_SECOND = 1000

#: Dropped from the session's environment: Claude Code refuses to start under a parent Claude Code that set it.
DROPPED_PARENT_ENV = "CLAUDECODE"

CLAUDE_CONFIG_DIR_ENV = "CLAUDE_CONFIG_DIR"

SESSION_OK = "OK"
SESSION_TIMEOUT = "TIMEOUT"
SESSION_ERROR = "ERROR"

#: How much of the harness's stderr and failure text a `[route <status>]` log line carries.
LOGGED_STDERR_CHARS = 1500
LOGGED_FAILURE_CHARS = 500
