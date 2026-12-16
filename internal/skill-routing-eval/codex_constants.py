"""Constants for running the routing eval's sessions in Codex instead of Claude Code."""

from codex_login_pool_types import LoginRetirementReason
from harness_session_constants import CHECKOUT_ROOT, SESSION_ERROR
from scoring import THROTTLED

#: The PreToolUse hook that reports every Codex tool call to the trace harness-run reads.
TOOL_CALL_TRACER_HOOK = CHECKOUT_ROOT / "internal" / "harness-evals" / "src" / "drivers" / "codex" / "tool-call-tracer.mjs"

#: The plugin as Codex names it, from the marketplace this checkout publishes.
CODEX_PLUGIN_ID = "muggle@muggle-works"

# Codex has no turn cap like `claude -p --max-turns`, so harness-run ends the
# session from outside: at its first skill open, or once it has made this many
# tool calls without one — about what the Claude session's two turns of
# orienting spend.
SESSION_MAX_TOOL_CALLS = 6

#: A session's status when its login could not carry it, by why the pool retires that login.
LOGIN_FAILURE_STATUS_BY_REASON = {
    LoginRetirementReason.USAGE_LIMIT: "USAGE_LIMITED",
    LoginRetirementReason.AUTH_FAILURE: "UNAUTHORIZED",
}

# With no pool to rotate through, a login failure scores like any failed
# session: a usage limit as the throttle its text also matches, an auth failure
# as a broken session.
UNPOOLED_STATUS_BY_REASON = {
    LoginRetirementReason.USAGE_LIMIT: THROTTLED,
    LoginRetirementReason.AUTH_FAILURE: SESSION_ERROR,
}
