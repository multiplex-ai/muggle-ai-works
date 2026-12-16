import io
import json
import subprocess
import sys
import tempfile
import unittest
from collections import Counter
from contextlib import redirect_stderr
from pathlib import Path
from unittest import mock

import harness_session
import router_eval
from harness_session_types import SessionRun
from pool_constants import ARM_FIELD, CLAUDE_CONFIG_DIR_FIELD
from pool_types import SweepArm
from route_constants import REPORT_NONE_REASONS_FIELD
from route_types import Host, NoneReason
from scoring import THROTTLED, scored_pass

SKILL_FIXTURE_TEMPLATE = '''---
name: {name}
description: {description}
---

# {name}
'''

COMPLETED_SESSION_END = json.dumps({
    "type": "session_end", "outcome": "completed", "exitCode": 0, "failureText": "",
    "errorTexts": [], "stderr": "", "isTurnCapReached": False,
})


def tool_call(tool_name: str, tool_input: dict) -> list[str]:
    """A harness-run `tool_call` event that opened no skill."""
    return [json.dumps({"type": "tool_call", "tool": tool_name, "arguments": tool_input})]


def skill_invocation(skill: str) -> list[str]:
    """A Claude `Skill` call and the `skill_opened` event harness-run reports after it."""
    return tool_call("Skill", {"skill": skill}) + [json.dumps({"type": "skill_opened", "skill": skill})]


def skill_read(tool_input: dict, skill: str, tool_name: str = "Read") -> list[str]:
    """A read of `skill`'s SKILL.md and the `skill_opened` event harness-run reports after it."""
    return tool_call(tool_name, tool_input) + [json.dumps({"type": "skill_opened", "skill": skill})]


def message(text: str) -> list[str]:
    return [json.dumps({"type": "message", "text": text})]


def session(*events: list[str]) -> list[str]:
    return [line for event in events for line in event]


def harness_run_stdout(events: list[str]) -> str:
    """What harness-run prints for a completed session made of `events`."""
    return "\n".join([*events, COMPLETED_SESSION_END])


def route_of(events: list[str]) -> str:
    return router_eval.parse_route_from_session(harness_session.parse_transcript(harness_run_stdout(events)))


def none_reason_of(events: list[str]) -> NoneReason:
    return router_eval.classify_none_reason(harness_session.parse_transcript(harness_run_stdout(events)))


def answer_of(events: list[str]) -> str:
    return router_eval.last_assistant_text(harness_session.parse_transcript(harness_run_stdout(events)))


class TestParseRouteFromSession(unittest.TestCase):
    def test_skill_tool_call_routes_to_skill(self):
        self.assertEqual(route_of(skill_invocation("muggle:muggle-test")), "muggle-test")

    def test_read_of_skill_md_routes_via_its_opened_skill(self):
        out = skill_read({"file_path": "C:\\repo\\plugin\\skills\\muggle-status\\SKILL.md"}, "muggle-status")
        self.assertEqual(route_of(out), "muggle-status")

    def test_orienting_bash_before_the_skill_still_routes(self):
        out = session(
            tool_call("Bash", {"command": "git status"}),
            skill_invocation("muggle:muggle-test"),
        )
        self.assertEqual(route_of(out), "muggle-test")

    def test_orienting_powershell_before_the_skill_still_routes(self):
        out = session(
            tool_call("PowerShell", {"command": "git diff"}),
            skill_invocation("muggle-do"),
        )
        self.assertEqual(route_of(out), "muggle-do")

    def test_read_of_a_source_file_does_not_end_the_scan(self):
        out = session(
            tool_call("Read", {"file_path": "C:\\repo\\src\\index.ts"}),
            skill_invocation("muggle-status"),
        )
        self.assertEqual(route_of(out), "muggle-status")

    def test_session_that_never_routes_is_none(self):
        out = session(
            tool_call("Bash", {"command": "ls"}),
            tool_call("Grep", {"pattern": "login"}),
            message("answered directly"),
        )
        self.assertEqual(route_of(out), router_eval.NONE)

    def test_answer_without_tool_call_is_none(self):
        self.assertEqual(route_of(message("answered directly")), router_eval.NONE)

    def test_an_empty_opened_skill_does_not_end_the_scan(self):
        out = session(skill_invocation(""), skill_invocation("muggle-test"))
        self.assertEqual(route_of(out), "muggle-test")

    def test_muggle_mcp_tool_call_is_a_muggle_route(self):
        out = tool_call("mcp__plugin_muggle_muggle__muggle-remote-project-list", {})
        self.assertEqual(route_of(out), "muggle-mcp-tool")

    def test_toolsearch_for_muggle_tools_is_a_muggle_route(self):
        out = tool_call("ToolSearch", {"query": "select:muggle-remote-project-list"})
        self.assertEqual(route_of(out), "muggle-tools")

    def test_toolsearch_for_unrelated_tools_is_not_a_route(self):
        out = tool_call("ToolSearch", {"query": "notebook jupyter"})
        self.assertEqual(route_of(out), router_eval.NONE)


class TestCodexRoutes(unittest.TestCase):
    SKILL_PATH = "/tmp/codex-home/plugins/cache/muggle-works/muggle/5.18.0/skills/muggle-test/SKILL.md"

    def test_a_skill_read_is_the_route(self):
        out = session(
            tool_call("Bash", {"command": "git status --short"}),
            skill_read({"command": f"sed -n '1,200p' '{self.SKILL_PATH}'"}, "muggle-test", "Bash"),
        )
        self.assertEqual(route_of(out), "muggle-test")

    def test_an_alias_read_scores_as_its_canonical_skill(self):
        alias, canonical = next(iter(router_eval.ALIAS_TO_CANONICAL.items()))
        out = skill_read({"command": f"cat /x/skills/{alias}/SKILL.md"}, alias, "Bash")
        self.assertEqual(route_of(out), canonical)

    def test_a_muggle_mcp_call_stands_in_when_no_skill_was_read(self):
        self.assertEqual(route_of(tool_call("mcp__muggle__muggle_local_check_status", {})), "muggle-mcp-tool")

    def test_why_a_codex_session_never_routed(self):
        oriented = session(
            tool_call("Bash", {"command": "git status --short"}),
            tool_call("Bash", {"command": "nl -ba src/checkout.js | sed -n '1,120p'"}),
            tool_call("view_image", {"path": "shot.png"}),
        )
        acted = session(
            tool_call("Bash", {"command": "git status"}),
            tool_call("apply_patch", {"command": "*** Begin Patch"}),
        )
        self.assertEqual(none_reason_of(message("Muggle cannot help with that.")), NoneReason.NO_TOOL_CALL)
        self.assertEqual(none_reason_of(oriented), NoneReason.ORIENTED_ONLY)
        self.assertEqual(none_reason_of(acted), NoneReason.ACTED_WITHOUT_ROUTING)


class TestLastAssistantText(unittest.TestCase):
    def test_the_answer_is_the_last_message_whitespace_collapsed(self):
        out = session(message("Looking first."), message("Muggle cannot\n  help with that."))
        self.assertEqual(answer_of(out), "Muggle cannot help with that.")

    def test_a_session_that_said_nothing_has_no_answer(self):
        self.assertEqual(answer_of(tool_call("Bash", {"command": "ls"})), "")


class TestRealRouteOutranksToolSignal(unittest.TestCase):
    def test_muggle_toolsearch_before_the_skill_scores_the_skill(self):
        out = session(
            tool_call("ToolSearch", {"query": "select:muggle-remote-project-list"}),
            skill_invocation("muggle:muggle-test"),
        )
        self.assertEqual(route_of(out), "muggle-test")

    def test_muggle_mcp_tool_before_the_skill_scores_the_skill(self):
        out = session(
            tool_call("mcp__plugin_muggle_muggle__muggle-remote-project-list", {}),
            skill_invocation("muggle-do"),
        )
        self.assertEqual(route_of(out), "muggle-do")

    def test_muggle_toolsearch_before_a_skill_md_read_scores_the_skill(self):
        out = session(
            tool_call("ToolSearch", {"query": "select:muggle-remote-project-list"}),
            skill_read({"file_path": "C:\\repo\\plugin\\skills\\muggle-status\\SKILL.md"}, "muggle-status"),
        )
        self.assertEqual(route_of(out), "muggle-status")

    def test_muggle_toolsearch_with_no_skill_anywhere_still_falls_back(self):
        out = session(
            tool_call("ToolSearch", {"query": "select:muggle-remote-project-list"}),
            tool_call("Bash", {"command": "ls"}),
            message("answered directly"),
        )
        self.assertEqual(route_of(out), "muggle-tools")

    def test_muggle_mcp_tool_with_no_skill_anywhere_still_falls_back(self):
        out = session(
            tool_call("mcp__plugin_muggle_muggle__muggle-remote-project-list", {}),
            tool_call("Bash", {"command": "ls"}),
        )
        self.assertEqual(route_of(out), "muggle-mcp-tool")

    def test_first_of_two_skill_invocations_wins(self):
        out = session(skill_invocation("muggle-test"), skill_invocation("muggle-do"))
        self.assertEqual(route_of(out), "muggle-test")

    def test_a_skill_md_read_beats_a_later_skill_invocation(self):
        out = session(
            skill_read({"file_path": "C:\\repo\\plugin\\skills\\muggle-status\\SKILL.md"}, "muggle-status"),
            skill_invocation("muggle-test"),
        )
        self.assertEqual(route_of(out), "muggle-status")

    def test_first_tool_signal_wins_when_the_session_never_routes(self):
        out = session(
            tool_call("ToolSearch", {"query": "select:muggle-remote-project-list"}),
            tool_call("mcp__plugin_muggle_muggle__muggle-remote-project-list", {}),
        )
        self.assertEqual(route_of(out), "muggle-tools")

    def test_session_touching_nothing_muggle_is_none(self):
        out = session(
            tool_call("ToolSearch", {"query": "notebook jupyter"}),
            tool_call("Bash", {"command": "ls"}),
        )
        self.assertEqual(route_of(out), router_eval.NONE)


class TestToolRoutesAgainstScoring(unittest.TestCase):
    def test_tool_routes_fail_the_negative_class(self):
        self.assertFalse(scored_pass(router_eval.NONE, "muggle-mcp-tool"))
        self.assertFalse(scored_pass(router_eval.NONE, "muggle-tools"))

    def test_tool_routes_miss_a_query_expecting_a_named_skill(self):
        self.assertFalse(scored_pass("muggle-test", "muggle-mcp-tool"))
        self.assertFalse(scored_pass("muggle-test", "muggle-tools"))

    def test_a_skill_fired_after_orienting_now_fails_the_negative_class(self):
        out = session(tool_call("Bash", {"command": "git status"}), skill_invocation("muggle-test"))
        self.assertFalse(scored_pass(router_eval.NONE, route_of(out)))

    def test_a_skill_after_a_tool_signal_passes_its_positive_query(self):
        out = session(
            tool_call("ToolSearch", {"query": "select:muggle-remote-project-list"}),
            skill_invocation("muggle-test"),
        )
        self.assertTrue(scored_pass("muggle-test", route_of(out)))

    def test_a_non_muggle_skill_still_passes_the_negative_class(self):
        out = session(
            tool_call("Bash", {"command": "git status"}),
            skill_invocation("superpowers:systematic-debugging"),
        )
        self.assertTrue(scored_pass(router_eval.NONE, route_of(out)))


class TestFormatRunProgress(unittest.TestCase):
    def test_line_carries_the_query(self):
        line = router_eval.format_run_progress(12, 78, "test before I merge", "muggle-test", "muggle-test")
        self.assertIn("test before I merge", line)
        self.assertIn("12/78", line)

    def test_matching_route_is_marked_ok(self):
        line = router_eval.format_run_progress(1, 3, "q", "muggle-test", "muggle-test")
        self.assertIn("ok", line)
        self.assertNotIn("MISS", line)

    def test_wrong_route_is_marked_miss(self):
        line = router_eval.format_run_progress(1, 3, "q", "none", "muggle-test")
        self.assertIn("MISS", line)

    def test_negative_query_passes_on_a_non_muggle_route(self):
        line = router_eval.format_run_progress(1, 3, "q", "systematic-debugging", router_eval.NONE)
        self.assertIn("ok", line)

    def test_negative_query_misses_when_a_muggle_skill_fires(self):
        line = router_eval.format_run_progress(1, 3, "q", "muggle-test", router_eval.NONE)
        self.assertIn("MISS", line)

    def test_long_query_is_truncated_to_one_line(self):
        line = router_eval.format_run_progress(1, 3, "x" * 400, "none", "none")
        self.assertLessEqual(len(line), 200)
        self.assertTrue(line.endswith("..."))

    def test_whitespace_is_collapsed_so_one_run_is_one_line(self):
        line = router_eval.format_run_progress(1, 3, "a\n  b\tc", "none", "none")
        self.assertIn("a b c", line)
        self.assertNotIn("\n", line)

    def test_line_is_ascii_so_windows_consoles_can_encode_it(self):
        line = router_eval.format_run_progress(1, 3, "q", "none", "none")
        line.encode("ascii")

    def test_a_miss_names_why_nothing_routed(self):
        line = router_eval.format_run_progress(
            1, 3, "q", "none", "muggle-test", NoneReason.ORIENTED_ONLY
        )
        self.assertIn("MISS", line)
        self.assertIn("route=none (oriented_only)", line)

    def test_a_routed_run_carries_no_reason(self):
        line = router_eval.format_run_progress(1, 3, "q", "muggle-test", "muggle-test")
        self.assertIn("route=muggle-test ::", line)
        for reason in NoneReason:
            self.assertNotIn(reason.value, line)


class TestAliasRoutesResolveToCanonical(unittest.TestCase):
    def test_alias_skill_invocation_scores_the_canonical_skill(self):
        out = skill_invocation("muggle:mfeedback")
        self.assertEqual(route_of(out), "muggle-feedback")

    def test_bare_alias_name_scores_the_canonical_skill(self):
        out = skill_invocation("mupgrade")
        self.assertEqual(route_of(out), "muggle-upgrade")

    def test_canonical_skill_invocation_passes_through(self):
        out = skill_invocation("muggle:muggle-test")
        self.assertEqual(route_of(out), "muggle-test")

    def test_non_muggle_skill_passes_through(self):
        out = skill_invocation("superpowers:brainstorming")
        self.assertEqual(route_of(out), "brainstorming")

    def test_a_name_that_is_no_alias_passes_through(self):
        self.assertEqual(router_eval.resolve_alias_route("mnevershipped"), "mnevershipped")
        self.assertEqual(router_eval.resolve_alias_route(""), "")

    def test_read_of_an_alias_skill_md_scores_the_canonical_skill(self):
        out = skill_read({"file_path": "/repo/plugin/skills/mtestlocal/SKILL.md"}, "mtestlocal")
        self.assertEqual(route_of(out), "muggle-test-feature-local")

    def test_alias_after_orienting_still_scores_the_canonical_skill(self):
        out = session(
            tool_call("Bash", {"command": "git status"}),
            skill_invocation("muggle:mregen"),
        )
        self.assertEqual(
            route_of(out), "muggle-test-regenerate-missing"
        )

    def test_every_shipped_alias_targets_a_canonical_muggle_skill(self):
        self.assertTrue(router_eval.ALIAS_TO_CANONICAL)
        for alias, canonical in router_eval.ALIAS_TO_CANONICAL.items():
            self.assertTrue(canonical.startswith("muggle"), alias)
            self.assertNotIn(canonical, router_eval.ALIAS_TO_CANONICAL)


class TestAliasRoutesAgainstScoring(unittest.TestCase):
    def test_alias_route_passes_its_canonical_positive_query(self):
        out = skill_invocation("muggle:mfeedback")
        self.assertTrue(scored_pass("muggle-feedback", route_of(out)))

    def test_alias_route_fails_the_negative_class(self):
        out = skill_invocation("muggle:mfeedback")
        route = route_of(out)
        self.assertFalse(scored_pass(router_eval.NONE, route))

    def test_alias_route_is_marked_a_miss_on_a_negative_query(self):
        out = skill_invocation("muggle:mtest")
        route = route_of(out)
        self.assertIn("MISS", router_eval.format_run_progress(1, 3, "q", route, router_eval.NONE))


class TestBuildAliasToCanonical(unittest.TestCase):
    def _write_skill(self, skills_dir, name, description):
        skill_dir = skills_dir / name
        skill_dir.mkdir(parents=True)
        (skill_dir / "SKILL.md").write_text(
            SKILL_FIXTURE_TEMPLATE.format(name=name, description=description),
            encoding="utf-8",
        )

    def test_map_is_derived_from_frontmatter_declarations(self):
        with tempfile.TemporaryDirectory() as tmp:
            skills_dir = Path(tmp)
            self._write_skill(
                skills_dir,
                "xshort",
                "Does the canonical work. Runs the `example-canonical` skill — invoke only when"
                " the user explicitly types `xshort`.",
            )
            self._write_skill(
                skills_dir, "example-canonical", "Does the real work and delegates to nothing."
            )
            self.assertEqual(
                router_eval.build_alias_to_canonical(skills_dir),
                {"xshort": "example-canonical"},
            )

    def test_declaration_outside_the_description_is_not_an_alias(self):
        with tempfile.TemporaryDirectory() as tmp:
            skills_dir = Path(tmp)
            self._write_skill(skills_dir, "example-canonical", "Does the real work.")
            body = skills_dir / "example-canonical" / "SKILL.md"
            body.write_text(
                body.read_text(encoding="utf-8")
                + "Users may reach this when an alias Runs the `example-canonical` skill.",
                encoding="utf-8",
            )
            self.assertEqual(router_eval.build_alias_to_canonical(skills_dir), {})

    def test_missing_skills_dir_yields_an_empty_map(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(router_eval.build_alias_to_canonical(Path(tmp) / "absent"), {})


class TestClassifyNoneReason(unittest.TestCase):
    def test_an_answer_with_no_tool_call_is_the_no_tool_reason(self):
        out = message("here is what muggle can do")
        self.assertEqual(none_reason_of(out), NoneReason.NO_TOOL_CALL)

    def test_an_empty_stream_is_the_no_tool_reason(self):
        self.assertEqual(none_reason_of([]), NoneReason.NO_TOOL_CALL)

    def test_orienting_shell_calls_are_the_oriented_reason(self):
        out = session(
            tool_call("Bash", {"command": "git status && git diff"}),
            tool_call("Bash", {"command": "ls"}),
        )
        self.assertEqual(none_reason_of(out), NoneReason.ORIENTED_ONLY)

    def test_powershell_orienting_is_the_oriented_reason(self):
        out = tool_call("PowerShell", {"command": "git status; Get-ChildItem"})
        self.assertEqual(none_reason_of(out), NoneReason.ORIENTED_ONLY)

    def test_hunting_for_a_tool_is_the_oriented_reason(self):
        out = session(
            tool_call("ToolSearch", {"query": "booking reservation"}),
            tool_call("ToolSearch", {"query": "restaurant table"}),
        )
        self.assertEqual(none_reason_of(out), NoneReason.ORIENTED_ONLY)

    def test_reading_and_searching_is_the_oriented_reason(self):
        out = session(
            tool_call("Grep", {"pattern": "login"}),
            tool_call("Read", {"file_path": "C:\\repo\\src\\index.ts"}),
        )
        self.assertEqual(none_reason_of(out), NoneReason.ORIENTED_ONLY)

    def test_running_the_task_itself_is_the_acting_reason(self):
        out = session(
            tool_call("Bash", {"command": "npm install"}),
            tool_call("Read", {"file_path": "C:\\repo\\src\\index.ts"}),
            tool_call("Bash", {"command": "npx playwright test"}),
        )
        self.assertEqual(none_reason_of(out), NoneReason.ACTED_WITHOUT_ROUTING)

    def test_a_long_read_only_investigation_is_still_the_oriented_reason(self):
        out = session(
            tool_call("Bash", {"command": 'git status --short && git diff --stat'}),
            tool_call("Bash", {"command": "git diff"}),
            tool_call("Bash", {"command": 'ls -a && git log --oneline -5 --stat'}),
            tool_call("Read", {"file_path": "C:\\repo\\package.json"}),
            tool_call("Read", {"file_path": "C:\\repo\\index.html"}),
            tool_call("Bash", {"command": "git stash list || true; git worktree list"}),
        )
        self.assertEqual(none_reason_of(out), NoneReason.ORIENTED_ONLY)

    def test_writing_a_file_after_orienting_is_the_acting_reason(self):
        out = session(
            tool_call("Bash", {"command": "git status"}),
            tool_call("Write", {"file_path": "checkout.spec.ts"}),
        )
        self.assertEqual(none_reason_of(out), NoneReason.ACTED_WITHOUT_ROUTING)

    def test_one_acting_segment_makes_the_whole_command_acting(self):
        out = tool_call("Bash", {"command": "git status && npm install"})
        self.assertEqual(none_reason_of(out), NoneReason.ACTED_WITHOUT_ROUTING)

    def test_a_redirect_writes_whatever_the_verb_reads(self):
        out = tool_call("Bash", {"command": "cat template.md > spec.md"})
        self.assertEqual(none_reason_of(out), NoneReason.ACTED_WITHOUT_ROUTING)

    def test_an_unrecognized_command_counts_as_acting(self):
        out = tool_call("Bash", {"command": "./scripts/seed-database.sh"})
        self.assertEqual(none_reason_of(out), NoneReason.ACTED_WITHOUT_ROUTING)

    def test_a_shell_call_carrying_no_command_counts_as_acting(self):
        out = tool_call("Bash", {})
        self.assertEqual(none_reason_of(out), NoneReason.ACTED_WITHOUT_ROUTING)

    def test_a_chained_diff_survey_is_the_oriented_reason(self):
        out = tool_call(
            "Bash", {"command": 'cd /x && git diff --stat && echo "---" && git diff'}
        )
        self.assertEqual(none_reason_of(out), NoneReason.ORIENTED_ONLY)

    def test_a_semicolon_separated_survey_is_the_oriented_reason(self):
        out = tool_call("Bash", {"command": 'git remote -v; echo "x"; ls -a'})
        self.assertEqual(none_reason_of(out), NoneReason.ORIENTED_ONLY)

    def test_probing_for_a_cli_with_powershell_is_the_oriented_reason(self):
        out = tool_call("PowerShell", {"command": (
            '(Get-Command aws -ErrorAction SilentlyContinue).Source;'
            ' Test-Path "$env:USERPROFILE\\.aws\\config"'
        )})
        self.assertEqual(none_reason_of(out), NoneReason.ORIENTED_ONLY)

    def test_a_piped_cmdlet_is_the_oriented_reason(self):
        out = tool_call(
            "PowerShell", {"command": "Get-ChildItem | Select-Object -First 5"}
        )
        self.assertEqual(none_reason_of(out), NoneReason.ORIENTED_ONLY)

    def test_a_discarded_stream_is_not_a_write(self):
        out = tool_call(
            "Bash", {"command": 'ls -a .github/workflows 2>/dev/null; cat netlify.toml 2>&1'}
        )
        self.assertEqual(none_reason_of(out), NoneReason.ORIENTED_ONLY)

    def test_a_destructive_segment_in_a_read_only_chain_counts_as_acting(self):
        out = tool_call("Bash", {"command": "git status && rm -rf build"})
        self.assertEqual(none_reason_of(out), NoneReason.ACTED_WITHOUT_ROUTING)

    def test_a_checkout_in_a_read_only_chain_counts_as_acting(self):
        out = tool_call("PowerShell", {"command": "git status; git checkout -b fix"})
        self.assertEqual(none_reason_of(out), NoneReason.ACTED_WITHOUT_ROUTING)


class TestNoneReasonLeavesScoringAlone(unittest.TestCase):
    SESSIONS_BY_REASON = {
        NoneReason.NO_TOOL_CALL: message("answered directly"),
        NoneReason.ORIENTED_ONLY: tool_call("Bash", {"command": "git status"}),
        NoneReason.ACTED_WITHOUT_ROUTING: tool_call("Bash", {"command": "npm install"}),
    }

    def test_every_reason_still_parses_as_the_literal_none_route(self):
        for reason, out in self.SESSIONS_BY_REASON.items():
            self.assertEqual(route_of(out), "none", reason)
            self.assertEqual(none_reason_of(out), reason)

    def test_the_negative_class_still_passes_whatever_the_reason(self):
        for reason, out in self.SESSIONS_BY_REASON.items():
            route = route_of(out)
            self.assertTrue(scored_pass(router_eval.NONE, route), reason)

    def test_a_positive_query_still_misses_whatever_the_reason(self):
        for reason, out in self.SESSIONS_BY_REASON.items():
            route = route_of(out)
            self.assertFalse(scored_pass("muggle-test", route), reason)

    def test_the_reason_never_leaks_into_the_scored_route(self):
        for reason, out in self.SESSIONS_BY_REASON.items():
            self.assertNotIn(reason.value, route_of(out))


class TestDetectRouteOutcome(unittest.TestCase):
    def _detect_from_events(self, events: list[str], host: Host = Host.CLAUDE_CODE):
        finished = subprocess.CompletedProcess(
            args=[], returncode=0, stdout=harness_run_stdout(events).encode("utf-8"), stderr=b"",
        )
        with mock.patch("subprocess.run", return_value=finished) as harness_run:
            outcome = router_eval.detect_route("q", ".", 10, None, host=host)
        self.harness_run_command = harness_run.call_args.args[0]
        return outcome

    def test_a_session_with_no_tool_call_scores_none_and_names_the_reason(self):
        outcome = self._detect_from_events(message("answered directly"))
        self.assertEqual(outcome.route, "none")
        self.assertEqual(outcome.none_reason, NoneReason.NO_TOOL_CALL)
        self.assertEqual(outcome.answer, "answered directly")
        self.assertTrue(scored_pass(router_eval.NONE, outcome.route))

    def test_a_session_that_only_oriented_scores_none_and_names_the_reason(self):
        outcome = self._detect_from_events(session(
            tool_call("Bash", {"command": "git status"}),
            tool_call("Bash", {"command": "git diff"}),
        ))
        self.assertEqual(outcome.route, "none")
        self.assertEqual(outcome.none_reason, NoneReason.ORIENTED_ONLY)
        self.assertFalse(scored_pass("muggle-browser-task", outcome.route))

    def test_a_routed_session_carries_no_reason(self):
        outcome = self._detect_from_events(session(skill_invocation("muggle:muggle-test"), message("Running it.")))
        self.assertEqual(outcome, router_eval.RouteOutcome("muggle-test", None, ""))

    def test_each_host_runs_its_own_session_through_harness_run(self):
        for host in Host:
            self._detect_from_events(skill_invocation("muggle-test"), host)
            self.assertEqual(self.harness_run_command[self.harness_run_command.index("--host") + 1], host.value)

    def test_a_codex_session_runs_on_the_login_pool_and_a_claude_session_on_none(self):
        pool = object()
        for host, expected_pool in ((Host.CODEX, pool), (Host.CLAUDE_CODE, None)):
            with mock.patch.object(router_eval, "CODEX_LOGIN_POOL", pool), \
                    mock.patch.object(harness_session, "run_session_on_pooled_login",
                                      return_value=SessionRun("OK")) as pooled:
                router_eval.detect_route("q", ".", 10, None, host=host, claude_config_dir="/cfg")
            request, login_pool = pooled.call_args.args
            self.assertEqual((request.host, request.prompt, request.claude_config_dir), (host, "q", "/cfg"))
            self.assertIs(login_pool, expected_pool)

    def test_a_throttled_session_is_retried_after_backing_off(self):
        statuses = iter([SessionRun(THROTTLED), SessionRun("OK")])
        with mock.patch.object(harness_session, "run_session_on_pooled_login", side_effect=lambda *_: next(statuses)), \
                mock.patch.object(router_eval.THROTTLE_GATE, "report_throttle") as report_throttle, \
                redirect_stderr(io.StringIO()):
            outcome = router_eval.detect_route("q", ".", 10, None)
        report_throttle.assert_called_once()
        self.assertEqual(outcome.route, router_eval.NONE)

    def test_a_timed_out_session_carries_no_reason(self):
        expired = subprocess.TimeoutExpired(cmd="node", timeout=1)
        with mock.patch("subprocess.run", side_effect=expired):
            outcome = router_eval.detect_route("q", ".", 1, None)
        self.assertEqual(outcome.route, "TIMEOUT")
        self.assertIsNone(outcome.none_reason)


class TestReportCarriesNoneReasons(unittest.TestCase):
    def _report_for(self, eval_set: list[dict], outcomes_by_query: dict) -> dict:
        with tempfile.TemporaryDirectory() as tmp:
            eval_set_path = Path(tmp) / "eval-set.json"
            eval_set_path.write_text(json.dumps(eval_set), encoding="utf-8")
            report_path = Path(tmp) / "report.json"
            scripted = {q: iter(outcomes) for q, outcomes in outcomes_by_query.items()}

            def scripted_detect(query, repo_root, timeout, model, host=Host.CLAUDE_CODE, claude_config_dir=None):
                return next(scripted[query])

            argv = [
                "router_eval.py",
                "--eval-set", str(eval_set_path),
                "--out", str(report_path),
                "--runs", "3",
                "--workers", "1",
            ]
            with mock.patch.object(router_eval, "detect_route", scripted_detect), \
                    mock.patch.object(sys, "argv", argv), redirect_stderr(io.StringIO()):
                router_eval.main()
            return json.loads(report_path.read_text(encoding="utf-8"))

    def test_reasons_are_aggregated_across_a_query_runs(self):
        report = self._report_for(
            [{"query": "book me a table", "expected_skill": "muggle-browser-task"}],
            {"book me a table": [
                router_eval.RouteOutcome("none", NoneReason.NO_TOOL_CALL),
                router_eval.RouteOutcome("none", NoneReason.ORIENTED_ONLY),
                router_eval.RouteOutcome("none", NoneReason.ORIENTED_ONLY),
            ]},
        )
        entry = report["results"][0]
        self.assertEqual(entry[REPORT_NONE_REASONS_FIELD], {"no_tool_call": 1, "oriented_only": 2})
        self.assertEqual(entry["fired"], ["none", "none", "none"])
        self.assertEqual(entry["majority"], "none")
        self.assertFalse(entry["pass"])

    def test_a_query_that_routed_carries_no_reasons(self):
        report = self._report_for(
            [{"query": "test my changes", "expected_skill": "muggle-test"}],
            {"test my changes": [router_eval.RouteOutcome("muggle-test", None)] * 3},
        )
        entry = report["results"][0]
        self.assertEqual(entry[REPORT_NONE_REASONS_FIELD], {})
        self.assertTrue(entry["pass"])

    def test_a_negative_query_that_never_routed_still_passes(self):
        report = self._report_for(
            [{"query": "what can muggle do", "expected_skill": "none"}],
            {"what can muggle do": [router_eval.RouteOutcome("none", NoneReason.NO_TOOL_CALL)] * 3},
        )
        entry = report["results"][0]
        self.assertEqual(entry["majority"], "none")
        self.assertTrue(entry["pass"])
        self.assertEqual(entry[REPORT_NONE_REASONS_FIELD], {"no_tool_call": 3})

    def test_rate_limited_runs_are_outvoted_by_the_run_that_got_through(self):
        report = self._report_for(
            [{"query": "muggle upgrade", "expected_skill": "muggle-upgrade"}],
            {"muggle upgrade": [
                router_eval.RouteOutcome(THROTTLED, None),
                router_eval.RouteOutcome(THROTTLED, None),
                router_eval.RouteOutcome("muggle-upgrade", None),
            ]},
        )
        entry = report["results"][0]
        self.assertEqual(entry["fired"], [THROTTLED, THROTTLED, "muggle-upgrade"])
        self.assertEqual(entry["majority"], "muggle-upgrade")
        self.assertTrue(entry["pass"])


class TestReportNamesItsHost(unittest.TestCase):
    def test_the_report_names_its_host(self):
        with tempfile.TemporaryDirectory() as tmp:
            eval_set = Path(tmp) / "eval-set.json"
            eval_set.write_text(json.dumps([{"query": "q", "expected_skill": "muggle-test"}]), encoding="utf-8")
            report = Path(tmp) / "report.json"
            argv = ["router_eval.py", "--eval-set", str(eval_set), "--out", str(report), "--runs", "1", "--host", "codex"]
            hosts = []

            def scripted_detect(query, repo_root, timeout, model, host=Host.CLAUDE_CODE, claude_config_dir=None):
                hosts.append(host)
                return router_eval.RouteOutcome("muggle-test", None)

            with mock.patch.object(router_eval, "detect_route", scripted_detect), \
                    mock.patch.object(sys, "argv", argv), redirect_stderr(io.StringIO()):
                router_eval.main()
            self.assertEqual(json.loads(report.read_text(encoding="utf-8"))["host"], "codex")
            self.assertEqual(hosts, [Host.CODEX])

    def test_a_probe_runs_under_claude_code_by_default_and_prints_only_the_route(self):
        outcome = router_eval.RouteOutcome("none", NoneReason.NO_TOOL_CALL, "I cannot help.")
        with mock.patch.object(router_eval, "detect_route", return_value=outcome) as detect, \
                mock.patch.object(sys, "argv", ["router_eval.py", "--probe", "q"]), \
                redirect_stderr(io.StringIO()) as err, mock.patch("sys.stdout", new_callable=io.StringIO) as printed:
            router_eval.main()
        self.assertIs(detect.call_args.kwargs["host"], Host.CLAUDE_CODE)
        self.assertEqual(printed.getvalue(), "none\n")
        self.assertIn("it answered instead: I cannot help.", err.getvalue())


class TestPairedSweepItems(unittest.TestCase):
    def test_each_item_runs_under_its_config_dir_and_reports_its_arm(self):
        control_dir = "/runner/.cc-config-control"
        eval_set = [
            {"query": "test my changes", "expected_skill": "muggle-test", ARM_FIELD: SweepArm.CANDIDATE.value},
            {"query": "test my changes", "expected_skill": "muggle-test", ARM_FIELD: SweepArm.CONTROL.value,
             CLAUDE_CONFIG_DIR_FIELD: control_dir},
        ]
        config_dirs = []
        with tempfile.TemporaryDirectory() as tmp:
            eval_set_path = Path(tmp) / "eval-set.json"
            eval_set_path.write_text(json.dumps(eval_set), encoding="utf-8")
            report_path = Path(tmp) / "report.json"

            def scripted_detect(query, repo_root, timeout, model, host=Host.CLAUDE_CODE, claude_config_dir=None):
                config_dirs.append(claude_config_dir)
                return router_eval.RouteOutcome("muggle-test", None)

            argv = ["router_eval.py", "--eval-set", str(eval_set_path), "--out", str(report_path),
                    "--runs", "2", "--workers", "1"]
            with mock.patch.object(router_eval, "detect_route", scripted_detect), \
                    mock.patch.object(sys, "argv", argv), redirect_stderr(io.StringIO()):
                router_eval.main()
            report = json.loads(report_path.read_text(encoding="utf-8"))
        self.assertEqual(Counter(config_dirs), Counter({None: 2, control_dir: 2}))
        self.assertEqual([row[ARM_FIELD] for row in report["results"]],
                         [SweepArm.CANDIDATE.value, SweepArm.CONTROL.value])

    def test_an_unpaired_item_reports_no_arm(self):
        with tempfile.TemporaryDirectory() as tmp:
            eval_set_path = Path(tmp) / "eval-set.json"
            eval_set_path.write_text(json.dumps([{"query": "q", "expected_skill": "muggle-test"}]), encoding="utf-8")
            report_path = Path(tmp) / "report.json"
            argv = ["router_eval.py", "--eval-set", str(eval_set_path), "--out", str(report_path),
                    "--runs", "1", "--workers", "1"]
            with mock.patch.object(router_eval, "detect_route",
                                   return_value=router_eval.RouteOutcome("muggle-test", None)), \
                    mock.patch.object(sys, "argv", argv), redirect_stderr(io.StringIO()):
                router_eval.main()
            report = json.loads(report_path.read_text(encoding="utf-8"))
        self.assertNotIn(ARM_FIELD, report["results"][0])


if __name__ == "__main__":
    unittest.main()
