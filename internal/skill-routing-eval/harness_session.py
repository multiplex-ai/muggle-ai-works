"""Routing-eval sessions, run through the TypeScript `harness-run` command for every host.

harness-run launches the host's CLI, ends the session the way the host allows
(Claude's turn cap; Codex at its first skill open or its tool-call cap), and
prints what the session did as NDJSON events. This module builds its argv,
reads the events back, and turns the closing `session_end` into the status the
eval scores, rotating Codex sessions through the login pool.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

import codex_login_pool
import throttle
from codex_constants import LOGIN_FAILURE_STATUS_BY_REASON, SESSION_MAX_TOOL_CALLS, UNPOOLED_STATUS_BY_REASON
from codex_login_pool_types import LoginRetirementReason
from harness_session_constants import (
    CHECKOUT_ROOT,
    CLAUDE_CONFIG_DIR_ENV,
    DEFAULT_NODE,
    DROPPED_PARENT_ENV,
    HARNESS_RUN_SCRIPT,
    LOGGED_FAILURE_CHARS,
    LOGGED_STDERR_CHARS,
    MILLISECONDS_PER_SECOND,
    NODE_ENV,
    SAFETY_TIMEOUT_MARGIN_SECONDS,
    SESSION_ERROR,
    SESSION_MAX_TURNS,
    SESSION_OK,
    SESSION_TIMEOUT,
    TSX_CLI,
)
from harness_session_types import (
    HarnessEventType,
    SessionEnd,
    SessionOutcome,
    SessionRequest,
    SessionRun,
    SessionTranscript,
    ToolCall,
)
from route_types import Host
from scoring import THROTTLED


def harness_run_command(request: SessionRequest) -> list[str]:
    """argv that runs one session through harness-run, capped the way its host allows.

    Output shape: `["node", ".../tsx/dist/cli.mjs", ".../harness-run/run.ts", "--host", "codex", "--prompt", "q", …]`
    """
    command = [
        os.environ.get(NODE_ENV, DEFAULT_NODE),
        str(TSX_CLI),
        str(HARNESS_RUN_SCRIPT),
        "--host", request.host.value,
        "--prompt", request.prompt,
        # harness-run runs from the checkout, so a relative repo root would name a different directory there.
        "--cwd", str(Path(request.repo_root).resolve()),
        "--timeout-ms", str(request.timeout_seconds * MILLISECONDS_PER_SECOND),
    ]
    if request.model:
        command += ["--model", request.model]
    if request.host is Host.CODEX:
        command += ["--max-tool-calls", str(SESSION_MAX_TOOL_CALLS), "--stop-at-skill-open"]
    else:
        command += ["--max-turns", str(SESSION_MAX_TURNS)]
    return command


def session_env(request: SessionRequest) -> dict[str, str]:
    """The environment the session inherits; a Claude session's `claude_config_dir` replaces the runner's own."""
    env = {name: value for name, value in os.environ.items() if name != DROPPED_PARENT_ENV}
    if request.host is Host.CLAUDE_CODE and request.claude_config_dir:
        env[CLAUDE_CONFIG_DIR_ENV] = request.claude_config_dir
    return env


def _session_end_of(event: dict) -> SessionEnd:
    """A `session_end` event as a SessionEnd. Raises ValueError for an outcome harness-run does not define."""
    exit_code = event.get("exitCode")
    error_texts = event.get("errorTexts")
    return SessionEnd(
        outcome=SessionOutcome(event.get("outcome")),
        exit_code=exit_code if isinstance(exit_code, int) else None,
        failure_text=str(event.get("failureText") or ""),
        error_texts=tuple(str(text) for text in error_texts) if isinstance(error_texts, list) else (),
        stderr=str(event.get("stderr") or ""),
        is_turn_cap_reached=bool(event.get("isTurnCapReached")),
    )


def parse_transcript(stdout: str) -> SessionTranscript:
    """The session harness-run reported on stdout; lines that are not one of its events are skipped.

    Output shape: `SessionTranscript(tool_calls=(ToolCall("Skill", {"skill": "muggle:muggle-test"}),),
    opened_skills=("muggle:muggle-test",), messages=(), session_end=SessionEnd(SessionOutcome.STOPPED, None))`
    """
    tool_calls: list[ToolCall] = []
    opened_skills: list[str] = []
    messages: list[str] = []
    session_end = None
    for line in stdout.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            event = json.loads(line)
            event_type = HarnessEventType(event.get("type"))
        except (json.JSONDecodeError, AttributeError, ValueError):
            continue
        if event_type is HarnessEventType.TOOL_CALL:
            tool_input = event.get("arguments")
            tool_calls.append(ToolCall(str(event.get("tool") or ""), tool_input if isinstance(tool_input, dict) else {}))
        elif event_type is HarnessEventType.SKILL_OPENED:
            opened_skills.append(str(event.get("skill") or ""))
        elif event_type is HarnessEventType.MESSAGE:
            messages.append(str(event.get("text") or ""))
        else:
            try:
                session_end = _session_end_of(event)
            except ValueError:
                continue
    return SessionTranscript(tuple(tool_calls), tuple(opened_skills), tuple(messages), session_end)


def _log_failed_session(status: str, exit_code: int | None, stderr: str, failure_text: str) -> None:
    """Say why a session failed: a status the caller only sees as a bare string is undiagnosable."""
    sys.stderr.write(
        f"  [route {status}] rc={exit_code}"
        f" stderr={stderr.strip()[-LOGGED_STDERR_CHARS:]!r}"
        f" stream={failure_text.strip()[:LOGGED_FAILURE_CHARS]!r}\n"
    )
    sys.stderr.flush()


def session_status(session_end: SessionEnd) -> str:
    """The eval's status for a session that ended as `session_end` says.

    Output shape: `"OK"`, `"TIMEOUT"`, `"THROTTLED"`, `"ERROR"`, or a LOGIN_FAILURE_STATUS_BY_REASON status
    """
    if session_end.outcome is SessionOutcome.TIMED_OUT:
        return SESSION_TIMEOUT
    if session_end.outcome is SessionOutcome.FAILED_TO_START:
        _log_failed_session(SESSION_ERROR, session_end.exit_code, session_end.stderr, session_end.failure_text)
        return SESSION_ERROR
    # harness-run stopped it at its route or its cap, which kills the harness:
    # the exit is not a failure, and the route is already in the events.
    if session_end.outcome is SessionOutcome.STOPPED:
        return SESSION_OK
    if session_end.exit_code == 0 and not session_end.failure_text:
        return SESSION_OK
    failure_text = "\n".join([session_end.failure_text, *session_end.error_texts, session_end.stderr])
    # Ahead of the throttle check, whose signature a usage limit's text also matches.
    retirement_reason = codex_login_pool.login_retirement_reason_of(failure_text)
    if retirement_reason is LoginRetirementReason.USAGE_LIMIT:
        return LOGIN_FAILURE_STATUS_BY_REASON[retirement_reason]
    if retirement_reason is None and throttle.is_throttle_text(failure_text):
        return THROTTLED
    # A Claude session that routes on its last allowed turn exits non-zero with
    # an `error_max_turns` result, though the route is already in its events.
    if session_end.is_turn_cap_reached:
        return SESSION_OK
    status = LOGIN_FAILURE_STATUS_BY_REASON[retirement_reason] if retirement_reason else SESSION_ERROR
    _log_failed_session(status, session_end.exit_code, session_end.stderr, session_end.failure_text)
    return status


def run_session(request: SessionRequest) -> SessionRun:
    """One session through harness-run, with its status and transcript."""
    try:
        completed = subprocess.run(
            harness_run_command(request),
            cwd=CHECKOUT_ROOT,
            env=session_env(request),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=request.timeout_seconds + SAFETY_TIMEOUT_MARGIN_SECONDS,
        )
    except subprocess.TimeoutExpired:
        return SessionRun(SESSION_TIMEOUT)
    transcript = parse_transcript(completed.stdout.decode("utf-8", errors="replace"))
    if transcript.session_end is None:
        # A usage error, or a crash before harness-run could report the session.
        harness_stderr = completed.stderr.decode("utf-8", errors="replace")
        _log_failed_session(SESSION_ERROR, completed.returncode, harness_stderr, "")
        return SessionRun(SESSION_ERROR, transcript)
    return SessionRun(session_status(transcript.session_end), transcript)


def run_session_on_pooled_login(
    request: SessionRequest, login_pool: codex_login_pool.CodexLoginPool | None
) -> SessionRun:
    """`run_session` on the pool's first usable login, rerun on the next while the login in use hits
    its usage limit or fails authentication. The first time a login is retired for an auth failure,
    stderr gets the `::warning` naming the secret to re-upload.

    Without a pool (every Claude session, and a Codex home with no pool) a usage limit returns THROTTLED
    and an auth failure ERROR, like any failed session.
    Raises NoUsableCodexLoginError once every pool login is used up or unauthorized.
    """
    while True:
        login_index = login_pool.install_active_login() if login_pool else None
        if login_pool and login_index is None:
            raise codex_login_pool.NoUsableCodexLoginError(login_pool.retired_logins())
        session_run = run_session(request)
        retirement_reason = next(
            (
                reason
                for reason, failure_status in LOGIN_FAILURE_STATUS_BY_REASON.items()
                if failure_status == session_run.status
            ),
            None,
        )
        if retirement_reason is None:
            return session_run
        if login_pool is None:
            return SessionRun(UNPOOLED_STATUS_BY_REASON[retirement_reason], session_run.transcript)
        rotation = login_pool.retire_login(login_index, retirement_reason)
        if rotation.is_newly_retired and rotation.reason is LoginRetirementReason.AUTH_FAILURE:
            print(codex_login_pool.unauthorized_login_warning(rotation), file=sys.stderr, flush=True)
        if rotation.next_login_index is None:
            raise codex_login_pool.NoUsableCodexLoginError(login_pool.retired_logins())
        print(f"  {codex_login_pool.describe_login_rotation(rotation)}", file=sys.stderr, flush=True)
