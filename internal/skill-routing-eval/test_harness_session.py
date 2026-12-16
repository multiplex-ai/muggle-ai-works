import io
import json
import os
import subprocess
import unittest
from contextlib import redirect_stderr
from pathlib import Path
from unittest import mock

import harness_session
from codex_constants import LOGIN_FAILURE_STATUS_BY_REASON, SESSION_MAX_TOOL_CALLS
from codex_login_pool_types import LoginRetirementReason
from harness_session_constants import (
    HARNESS_RUN_SCRIPT,
    SAFETY_TIMEOUT_MARGIN_SECONDS,
    SESSION_ERROR,
    SESSION_MAX_TURNS,
    SESSION_OK,
    SESSION_TIMEOUT,
    TSX_CLI,
)
from harness_session_types import SessionEnd, SessionOutcome, SessionRequest, SessionRun, ToolCall
from route_types import Host
from scoring import THROTTLED

USAGE_LIMITED = LOGIN_FAILURE_STATUS_BY_REASON[LoginRetirementReason.USAGE_LIMIT]
UNAUTHORIZED = LOGIN_FAILURE_STATUS_BY_REASON[LoginRetirementReason.AUTH_FAILURE]

CLAUDE_REQUEST = SessionRequest(host=Host.CLAUDE_CODE, prompt="test my changes", repo_root=".", timeout_seconds=10)
CODEX_REQUEST = SessionRequest(host=Host.CODEX, prompt="test my changes", repo_root=".", timeout_seconds=10)

# What harness-run prints for a Claude session that oriented, then routed.
ROUTED_STDOUT = "\n".join([
    '{"type":"tool_call","tool":"Bash","arguments":{"command":"git status"}}',
    '{"type":"tool_call","tool":"Skill","arguments":{"skill":"muggle:muggle-test"}}',
    '{"type":"skill_opened","skill":"muggle:muggle-test"}',
    '{"type":"message","text":"I\'ll run the acceptance test."}',
    '{"type":"session_end","outcome":"completed","exitCode":0,"failureText":"","errorTexts":[],"stderr":"","isTurnCapReached":false}',
])


def session_end_line(**fields) -> str:
    return json.dumps({
        "type": "session_end", "outcome": "completed", "exitCode": 0, "failureText": "",
        "errorTexts": [], "stderr": "", "isTurnCapReached": False, **fields,
    })


def finished_harness_run(stdout: str, returncode: int = 0, stderr: str = "") -> subprocess.CompletedProcess:
    return subprocess.CompletedProcess(
        args=[], returncode=returncode, stdout=stdout.encode("utf-8"), stderr=stderr.encode("utf-8")
    )


def status_of(**fields) -> tuple[str, str]:
    """The status of a session ending with `fields`, and what it logged to stderr."""
    end = harness_session.parse_transcript(session_end_line(**fields)).session_end
    with redirect_stderr(io.StringIO()) as err:
        status = harness_session.session_status(end)
    return status, err.getvalue()


class TestHarnessRunCommand(unittest.TestCase):
    def test_it_runs_harness_run_under_tsx_from_this_checkout(self):
        command = harness_session.harness_run_command(CLAUDE_REQUEST)
        self.assertEqual(command[1:3], [str(TSX_CLI), str(HARNESS_RUN_SCRIPT)])
        self.assertEqual(command[command.index("--host") + 1], "claude-code")
        self.assertEqual(command[command.index("--prompt") + 1], "test my changes")
        self.assertEqual(command[command.index("--timeout-ms") + 1], "10000")

    def test_the_node_executable_comes_from_the_environment(self):
        with mock.patch.dict(os.environ, {"NODE": "/opt/node/bin/node"}):
            self.assertEqual(harness_session.harness_run_command(CLAUDE_REQUEST)[0], "/opt/node/bin/node")

    def test_a_relative_repo_root_is_resolved_before_harness_run_changes_directory(self):
        command = harness_session.harness_run_command(CLAUDE_REQUEST)
        self.assertEqual(command[command.index("--cwd") + 1], str(Path(".").resolve()))

    def test_a_claude_session_gets_the_orient_then_route_turn_budget(self):
        command = harness_session.harness_run_command(CLAUDE_REQUEST)
        self.assertEqual(command[command.index("--max-turns") + 1], str(SESSION_MAX_TURNS))
        self.assertGreaterEqual(SESSION_MAX_TURNS, 2)
        self.assertNotIn("--max-tool-calls", command)
        self.assertNotIn("--stop-at-skill-open", command)

    def test_a_codex_session_is_ended_at_its_first_skill_open_or_its_tool_call_cap(self):
        command = harness_session.harness_run_command(CODEX_REQUEST)
        self.assertEqual(command[command.index("--host") + 1], "codex")
        self.assertEqual(command[command.index("--max-tool-calls") + 1], str(SESSION_MAX_TOOL_CALLS))
        self.assertIn("--stop-at-skill-open", command)
        self.assertNotIn("--max-turns", command)

    def test_the_model_is_passed_only_when_named(self):
        self.assertNotIn("--model", harness_session.harness_run_command(CODEX_REQUEST))
        named = SessionRequest(host=Host.CODEX, prompt="q", repo_root=".", timeout_seconds=1, model="gpt-test")
        command = harness_session.harness_run_command(named)
        self.assertEqual(command[command.index("--model") + 1], "gpt-test")


class TestSessionEnv(unittest.TestCase):
    def test_the_parent_claude_code_marker_is_dropped(self):
        with mock.patch.dict(os.environ, {"CLAUDECODE": "1", "CODEX_HOME": "/home/codex"}):
            env = harness_session.session_env(CODEX_REQUEST)
        self.assertNotIn("CLAUDECODE", env)
        self.assertEqual(env["CODEX_HOME"], "/home/codex")

    def test_a_control_session_routes_against_its_own_config_dir(self):
        control = SessionRequest(host=Host.CLAUDE_CODE, prompt="q", repo_root=".", timeout_seconds=1,
                                 claude_config_dir="/runner/.cc-config-control")
        with mock.patch.dict(os.environ, {"CLAUDE_CONFIG_DIR": "/runner/.cc-config"}):
            self.assertEqual(harness_session.session_env(control)["CLAUDE_CONFIG_DIR"], "/runner/.cc-config-control")

    def test_a_candidate_session_keeps_the_runner_config_dir(self):
        with mock.patch.dict(os.environ, {"CLAUDE_CONFIG_DIR": "/runner/.cc-config"}):
            self.assertEqual(harness_session.session_env(CLAUDE_REQUEST)["CLAUDE_CONFIG_DIR"], "/runner/.cc-config")

    def test_a_codex_session_ignores_a_claude_config_dir(self):
        codex = SessionRequest(host=Host.CODEX, prompt="q", repo_root=".", timeout_seconds=1,
                               claude_config_dir="/runner/.cc-config-control")
        with mock.patch.dict(os.environ, {"CLAUDE_CONFIG_DIR": "/runner/.cc-config"}):
            self.assertEqual(harness_session.session_env(codex)["CLAUDE_CONFIG_DIR"], "/runner/.cc-config")


class TestParseTranscript(unittest.TestCase):
    def test_events_are_read_in_order_by_type(self):
        transcript = harness_session.parse_transcript(ROUTED_STDOUT)
        self.assertEqual(transcript.tool_calls, (
            ToolCall("Bash", {"command": "git status"}),
            ToolCall("Skill", {"skill": "muggle:muggle-test"}),
        ))
        self.assertEqual(transcript.opened_skills, ("muggle:muggle-test",))
        self.assertEqual(transcript.messages, ("I'll run the acceptance test.",))
        self.assertEqual(transcript.session_end, SessionEnd(SessionOutcome.COMPLETED, 0))

    def test_the_session_end_carries_every_field(self):
        line = session_end_line(outcome="completed", exitCode=1, failureText="turn failed",
                                errorTexts=["retrying 1/5"], stderr="boom", isTurnCapReached=True)
        self.assertEqual(
            harness_session.parse_transcript(line).session_end,
            SessionEnd(SessionOutcome.COMPLETED, 1, "turn failed", ("retrying 1/5",), "boom", True),
        )

    def test_a_killed_session_has_no_exit_code(self):
        end = harness_session.parse_transcript(session_end_line(outcome="timed-out", exitCode=None)).session_end
        self.assertEqual((end.outcome, end.exit_code), (SessionOutcome.TIMED_OUT, None))

    def test_input_that_was_not_an_object_reads_as_empty(self):
        stdout = '{"type":"tool_call","tool":"Bash","arguments":null}\n{"type":"tool_call","tool":"custom","arguments":"raw"}'
        self.assertEqual(
            harness_session.parse_transcript(stdout).tool_calls, (ToolCall("Bash", {}), ToolCall("custom", {}))
        )

    def test_lines_that_are_not_harness_run_events_are_skipped(self):
        stdout = "\n".join([
            "not json",
            "[1, 2]",
            '{"type":"assistant","message":{"content":[]}}',
            '{"type":"session_end","outcome":"exploded"}',
            "",
            '{"type":"skill_opened","skill":"muggle-do"}',
        ])
        transcript = harness_session.parse_transcript(stdout)
        self.assertEqual(transcript.opened_skills, ("muggle-do",))
        self.assertEqual(transcript.tool_calls, ())
        self.assertIsNone(transcript.session_end)


class TestSessionStatus(unittest.TestCase):
    def test_a_clean_exit_is_ok(self):
        self.assertEqual(status_of(), (SESSION_OK, ""))

    def test_a_session_harness_run_stopped_is_ok_whatever_its_exit(self):
        self.assertEqual(status_of(outcome="stopped", exitCode=None, stderr="killed")[0], SESSION_OK)

    def test_a_session_past_its_deadline_times_out(self):
        self.assertEqual(status_of(outcome="timed-out", exitCode=None)[0], SESSION_TIMEOUT)

    def test_a_session_that_never_started_is_an_error_that_says_why(self):
        status, logged = status_of(outcome="failed-to-start", exitCode=None, failureText="spawn codex ENOENT")
        self.assertEqual(status, SESSION_ERROR)
        self.assertIn("[route ERROR]", logged)
        self.assertIn("spawn codex ENOENT", logged)

    def test_a_used_up_login_is_told_apart_from_a_throttle(self):
        usage_limit = "You've hit your usage limit. Upgrade to Pro, or try again in 3 days."
        self.assertEqual(status_of(exitCode=1, failureText=usage_limit)[0], USAGE_LIMITED)

    def test_a_used_up_login_wins_over_a_reached_turn_cap(self):
        status, _ = status_of(exitCode=1, stderr="usage limit reached", isTurnCapReached=True)
        self.assertEqual(status, USAGE_LIMITED)

    def test_a_rate_limited_session_is_throttled(self):
        failure = json.dumps({"type": "result", "is_error": True, "result": "rate limit reached"})
        self.assertEqual(status_of(exitCode=1, failureText=failure), (THROTTLED, ""))

    def test_a_throttle_named_only_in_a_retried_error_still_throttles_a_failed_session(self):
        self.assertEqual(status_of(exitCode=1, errorTexts=["429 Too Many Requests"])[0], THROTTLED)

    def test_a_turn_cap_reached_after_routing_is_a_completed_session(self):
        failure = json.dumps({"type": "result", "is_error": True, "subtype": "error_max_turns"})
        self.assertEqual(status_of(exitCode=1, failureText=failure, isTurnCapReached=True), (SESSION_OK, ""))

    def test_a_rejected_login_is_unauthorized_and_says_why(self):
        status, logged = status_of(exitCode=1, stderr="Error: workspace routing discovery unauthorized (401)")
        self.assertEqual(status, UNAUTHORIZED)
        self.assertIn("[route UNAUTHORIZED]", logged)
        self.assertIn("unauthorized (401)", logged)

    def test_a_rejected_login_is_not_mistaken_for_a_throttle(self):
        status, _ = status_of(exitCode=1, failureText="401 Unauthorized", errorTexts=["rate limit"])
        self.assertEqual(status, UNAUTHORIZED)

    def test_any_other_failure_is_an_error_that_says_why(self):
        status, logged = status_of(exitCode=1, failureText="unexpected status 500 Internal Server Error")
        self.assertEqual(status, SESSION_ERROR)
        self.assertIn("500 Internal Server Error", logged)

    def test_a_failure_text_fails_a_session_that_exited_zero(self):
        self.assertEqual(status_of(exitCode=0, failureText="turn failed")[0], SESSION_ERROR)

    def test_errors_codex_retried_past_are_not_a_failure(self):
        status = status_of(exitCode=0, errorTexts=["stream disconnected before completion; retrying 1/5"])
        self.assertEqual(status, (SESSION_OK, ""))


class TestRunSession(unittest.TestCase):
    def test_a_session_is_read_off_harness_run_s_events(self):
        with mock.patch("subprocess.run", return_value=finished_harness_run(ROUTED_STDOUT)) as harness_run:
            session_run = harness_session.run_session(CODEX_REQUEST)
        self.assertEqual(session_run.status, SESSION_OK)
        self.assertEqual(session_run.transcript.opened_skills, ("muggle:muggle-test",))
        self.assertEqual(harness_run.call_args.args[0], harness_session.harness_run_command(CODEX_REQUEST))
        self.assertEqual(harness_run.call_args.kwargs["timeout"], 10 + SAFETY_TIMEOUT_MARGIN_SECONDS)

    def test_a_harness_run_past_its_own_deadline_times_out(self):
        expired = subprocess.TimeoutExpired(cmd="node", timeout=1)
        with mock.patch("subprocess.run", side_effect=expired):
            self.assertEqual(harness_session.run_session(CLAUDE_REQUEST).status, SESSION_TIMEOUT)

    def test_a_harness_run_that_reported_no_session_is_an_error_that_says_why(self):
        refused = finished_harness_run("", returncode=2, stderr="unknown host: claude")
        with mock.patch("subprocess.run", return_value=refused), redirect_stderr(io.StringIO()) as err:
            self.assertEqual(harness_session.run_session(CLAUDE_REQUEST).status, SESSION_ERROR)
        self.assertIn("rc=2", err.getvalue())
        self.assertIn("unknown host: claude", err.getvalue())


class TestRunSessionOnPooledLogin(unittest.TestCase):
    def test_without_a_pool_a_session_passes_through(self):
        session_run = SessionRun(SESSION_OK)
        with mock.patch.object(harness_session, "run_session", return_value=session_run) as run:
            self.assertIs(harness_session.run_session_on_pooled_login(CLAUDE_REQUEST, None), session_run)
        run.assert_called_once_with(CLAUDE_REQUEST)

    def test_without_a_pool_a_login_failure_scores_like_any_failed_session(self):
        for request in (CLAUDE_REQUEST, CODEX_REQUEST):
            with mock.patch.object(harness_session, "run_session", return_value=SessionRun(USAGE_LIMITED)):
                self.assertEqual(harness_session.run_session_on_pooled_login(request, None).status, THROTTLED)
            with mock.patch.object(harness_session, "run_session", return_value=SessionRun(UNAUTHORIZED)):
                self.assertEqual(harness_session.run_session_on_pooled_login(request, None).status, SESSION_ERROR)


if __name__ == "__main__":
    unittest.main()
