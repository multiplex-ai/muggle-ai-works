#!/usr/bin/env python3
"""Real-router triggering eval (Windows-safe).

Runs each query as one session of the host's CLI, through harness-run (see
harness_session.py), inside a repo where the muggle plugin is active, and
detects which muggle skill, if any, the session opens. A Claude Code session is
turn-capped: the cap leaves room to orient before routing, and ends the session
once the route is made, so the routed skill never runs anything. A Codex
session (`--host codex`, its home prepared by codex_session.py) is ended at its
first skill open or its tool-call cap.

Each query is labeled with the skill we expect to fire (or "none"). Every query
runs N times; we report, per query, the distribution of skills that fired plus a
majority-vote pass/fail against the expected label. A run that reached no skill
also records why it never routed — diagnostic data alongside the route, scored
as nothing.
"""

import argparse
import json
import re
import sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from threading import Lock

import codex_login_pool
import harness_session
import throttle
from harness_session_constants import SESSION_OK
from harness_session_types import SessionRequest, SessionTranscript
from pool_constants import ARM_FIELD, CLAUDE_CONFIG_DIR_FIELD, DEFAULT_ROUTING_WORKERS
from route_constants import (
    COMMAND_VERB_EDGE_CHARS,
    DISCARDED_REDIRECT,
    INSPECTION_COMMANDS,
    INSPECTION_TOOL_NAMES,
    MAX_COMMAND_VERB_TOKENS,
    OUTPUT_REDIRECT,
    REPORT_NONE_REASONS_FIELD,
    SHELL_TOOL_NAMES,
)
from route_types import Host, NoneReason, RouteOutcome
from scoring import NONE, THROTTLED, majority_route, scored_pass

# Shared across the worker pool: one rate-limited run pauses new starts for all.
THROTTLE_GATE = throttle.ThrottleGate()

# Shared across the worker pool too: a login one run retires is skipped by every
# run after it, in this process and the job's others.
CODEX_LOGIN_POOL = codex_login_pool.CodexLoginPool.from_env()

PROGRESS_QUERY_CHARS = 140

# The plugin tree sits beside `internal/` in the checkout, so the map is anchored
# to this file: `--repo-root` points at a throwaway clean cwd in CI, not here.
PLUGIN_SKILLS_DIR = Path(__file__).resolve().parents[2] / "plugin" / "skills"

ALIAS_TARGET_PATTERN = re.compile(
    r"^description:.*\bRuns the `([^`]+)` skill", re.MULTILINE
)

COMMAND_SEGMENT_PATTERN = re.compile(r"&&|\|\||[;|\n]")

DISCARDED_REDIRECT_PATTERN = re.compile(DISCARDED_REDIRECT, re.IGNORECASE)


def build_alias_to_canonical(skills_dir: Path) -> dict[str, str]:
    """Alias skill name to the canonical skill it delegates to, read from SKILL.md frontmatter.

    Derived from the tree rather than listed here, so an alias added later is
    resolved without touching the eval. A missing or unreadable skills tree
    yields an empty map, leaving routes unresolved rather than ending the run.

    Output shape: `{"mfeedback": "muggle-feedback", "mtestlocal": "muggle-test-feature-local"}`
    """
    alias_to_canonical: dict[str, str] = {}
    try:
        skill_files = sorted(skills_dir.glob("*/SKILL.md"))
    except OSError:
        return alias_to_canonical
    for skill_file in skill_files:
        try:
            declaration = skill_file.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        target = ALIAS_TARGET_PATTERN.search(declaration)
        if target:
            alias_to_canonical[skill_file.parent.name] = target.group(1)
    return alias_to_canonical


ALIAS_TO_CANONICAL = build_alias_to_canonical(PLUGIN_SKILLS_DIR)


def resolve_alias_route(route: str) -> str:
    """Canonical skill behind an alias route; every other route passes through unchanged.

    Routing through an alias reaches exactly the canonical skill, so scoring the
    bare alias name counts a correct route as a miss — and hides it from the
    negative class, which only rejects routes starting with "muggle".

    Output shape: `"mfeedback"` -> `"muggle-feedback"`
    """
    return ALIAS_TO_CANONICAL.get(route, route)


def format_run_progress(
    done: int,
    total: int,
    query: str,
    route: str,
    expected: str,
    none_reason: NoneReason | None = None,
) -> str:
    """One live progress line, naming the query that produced `route`.

    Runs complete out of order across the worker pool, so each line has to carry
    its own query — a bare route belongs to whichever of N parallel sessions
    happened to finish. The marker scores this single run against the query's
    label; reported accuracy still scores the majority route across its runs. A
    run that reached no skill also names why, so the CI log is diagnosable
    without re-running the query by hand.

    Output shape: `  12/78 MISS route=none (oriented_only) :: test my changes before I open the PR`
    """
    marker = "ok  " if scored_pass(expected, route) else "MISS"
    reason_note = f" ({none_reason.value})" if none_reason else ""
    shown = " ".join(query.split())
    if len(shown) > PROGRESS_QUERY_CHARS:
        shown = shown[: PROGRESS_QUERY_CHARS - 3] + "..."
    return f"  {done}/{total} {marker} route={route}{reason_note} :: {shown}"


def normalize_skill(raw: str) -> str:
    if not raw:
        return ""
    return raw.split(":")[-1].strip()


def _muggle_tool_signal(tool_name: str, tool_input: dict) -> str:
    """`"muggle-mcp-tool"` or `"muggle-tools"` when the call reaches for muggle tooling, else ""."""
    if tool_name.startswith("mcp__") and "muggle" in tool_name:
        return "muggle-mcp-tool"
    if tool_name == "ToolSearch" and "muggle" in str(tool_input).lower():
        return "muggle-tools"
    return ""


def parse_route_from_session(transcript: SessionTranscript) -> str:
    """First skill the session opened, or NONE if it never routed.

    A realistic query makes the model orient (`git status`, `ls`) before it
    routes, so a scan that stops at the first tool call scores a healthy session
    as a miss. Muggle ships its MCP tools deferred, so a healthy session often
    loads them via ToolSearch before invoking anything else; that proves the
    plugin is loaded but not which skill won, so it only stands in when the whole
    session invoked no skill. Both of its spellings start with "muggle", so they
    miss a positive query expecting a named skill and correctly fail the negative
    class, which passes only when nothing muggle fires. A route that names an
    alias skill is reported as the canonical skill it delegates to.

    Output shape: `"muggle-test"`
    """
    for opened_skill in transcript.opened_skills:
        route = normalize_skill(opened_skill)
        if route:
            return resolve_alias_route(route)
    for tool_call in transcript.tool_calls:
        muggle_tool_signal = _muggle_tool_signal(tool_call.tool_name, tool_call.tool_input)
        if muggle_tool_signal:
            return muggle_tool_signal
    return NONE


def _is_inspection_command(command: str) -> bool:
    """True when every segment of a shell command reports state without changing it."""
    segments = [seg for seg in COMMAND_SEGMENT_PATTERN.split(command) if seg.strip()]
    if not segments:
        return False
    for segment in segments:
        if OUTPUT_REDIRECT in DISCARDED_REDIRECT_PATTERN.sub("", segment):
            return False
        tokens = [token.strip(COMMAND_VERB_EDGE_CHARS).lower() for token in segment.split()]
        verbs = {" ".join(tokens[:n]) for n in range(1, MAX_COMMAND_VERB_TOKENS + 1)}
        if not verbs & INSPECTION_COMMANDS:
            return False
    return True


def _is_inspection_call(tool_name: str, tool_input: dict) -> bool:
    """True when a tool call looked at the repo rather than acting on it."""
    if tool_name in SHELL_TOOL_NAMES:
        return _is_inspection_command(str(tool_input.get("command", "")))
    return tool_name in INSPECTION_TOOL_NAMES


def classify_none_reason(transcript: SessionTranscript) -> NoneReason:
    """Why a session that reached no skill never routed, read off its tool calls.

    A bare `none` reads the same whether the model answered the query outright,
    oriented and stopped, or reached for a tool that could act — and those want
    different fixes (a mislabelled query, a description that never won, a
    description the model never looked for), so the route carries the reason
    alongside it. The acting bucket is decided by what the events can prove: a
    call is `ACTED_WITHOUT_ROUTING` when it is not provably read-only — an
    unrecognized command verb, a real output redirect, or a writing tool.

    Output shape: `NoneReason.ORIENTED_ONLY`
    """
    for tool_call in transcript.tool_calls:
        if not _is_inspection_call(tool_call.tool_name, tool_call.tool_input):
            return NoneReason.ACTED_WITHOUT_ROUTING
    return NoneReason.ORIENTED_ONLY if transcript.tool_calls else NoneReason.NO_TOOL_CALL


def last_assistant_text(transcript: SessionTranscript) -> str:
    """The session's final prose, whitespace-collapsed, for a `none` that needs explaining.

    `no_tool_call` covers two very different sessions — one that could not reach a tool, and one
    that simply answered the query itself — and the preflight's own error names three causes it
    cannot tell apart. The answer text separates them at a glance.
    """
    text = next((message for message in reversed(transcript.messages) if message), "")
    return " ".join(text.split())


def detect_route(
    query: str,
    repo_root: str,
    timeout: int,
    model: str | None,
    host: Host = Host.CLAUDE_CODE,
    claude_config_dir: str | None = None,
) -> RouteOutcome:
    """One query's route, carrying why it never routed when the route is `none`.

    `claude_config_dir` applies to Claude sessions only; a Codex session's plugin
    comes from $CODEX_HOME, and its login from the pool resolve-codex-auth left,
    rotated past one that runs out or is rejected.

    Raises NoUsableCodexLoginError once every pool login is used up or unauthorized.

    Output shape: `RouteOutcome(route="none", none_reason=NoneReason.ORIENTED_ONLY)`
    """
    request = SessionRequest(
        host=host,
        prompt=query,
        repo_root=repo_root,
        timeout_seconds=timeout,
        model=model,
        claude_config_dir=claude_config_dir,
    )
    login_pool = CODEX_LOGIN_POOL if host is Host.CODEX else None
    attempt = 1
    while True:
        THROTTLE_GATE.wait_until_clear()
        session_run = harness_session.run_session_on_pooled_login(request, login_pool)
        status = session_run.status
        if status == THROTTLED and attempt <= throttle.MAX_THROTTLE_RETRIES:
            backoff = throttle.backoff_seconds(attempt)
            THROTTLE_GATE.report_throttle(backoff)
            print(
                f"  rate-limited (attempt {attempt}/{throttle.MAX_THROTTLE_RETRIES + 1}) — backing off {backoff:.0f}s",
                file=sys.stderr, flush=True,
            )
            attempt += 1
            continue
        if status == SESSION_OK:
            route = parse_route_from_session(session_run.transcript)
            reason = classify_none_reason(session_run.transcript) if route == NONE else None
            answer = last_assistant_text(session_run.transcript) if reason else ""
            return RouteOutcome(route, reason, answer)
        # TIMEOUT / ERROR score like a silent `none`; THROTTLED-with-retries-exhausted
        # is no result and casts no vote (scoring.majority_route). All stay
        # attributable in the fired[] lists.
        return RouteOutcome(status, None, "")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--eval-set")
    ap.add_argument("--repo-root", default=".")
    ap.add_argument("--model", default=None)
    ap.add_argument("--runs", type=int, default=3)
    ap.add_argument("--workers", type=int, default=DEFAULT_ROUTING_WORKERS)
    ap.add_argument("--timeout", type=int, default=120)
    ap.add_argument("--out")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--probe", help="route a single query, print the detected skill, and exit (CI preflight)")
    ap.add_argument(
        "--host",
        choices=[host.value for host in Host],
        default=Host.CLAUDE_CODE.value,
        help="the agent CLI the sessions run in; codex needs a CODEX_HOME prepared by codex_session.py",
    )
    args = ap.parse_args()
    host = Host(args.host)

    if args.probe:
        outcome = detect_route(args.probe, args.repo_root, args.timeout, args.model, host=host)
        if outcome.none_reason:
            # The preflight reads stdout as the bare route, so a failed probe can
            # only explain itself on stderr.
            print(f"  no route: {outcome.none_reason.value}", file=sys.stderr)
            if outcome.answer:
                print(f"  it answered instead: {outcome.answer[:300]}", file=sys.stderr)
        print(outcome.route)
        return
    if not args.eval_set or not args.out:
        ap.error("--eval-set and --out are required unless --probe is given")

    eval_set = json.loads(Path(args.eval_set).read_text(encoding="utf-8"))
    if args.limit:
        eval_set = eval_set[: args.limit]

    jobs = []
    for qi, item in enumerate(eval_set):
        for _ in range(args.runs):
            jobs.append((qi, item["query"], item.get(CLAUDE_CONFIG_DIR_FIELD)))

    results = [None] * len(jobs)
    done = 0
    lock = Lock()

    def work(i):
        _qi, query, claude_config_dir = jobs[i]
        return i, detect_route(
            query, args.repo_root, args.timeout, args.model, host=host, claude_config_dir=claude_config_dir
        )

    with ThreadPoolExecutor(max_workers=args.workers) as ex:
        futs = [ex.submit(work, i) for i in range(len(jobs))]
        for fut in as_completed(futs):
            i, outcome = fut.result()
            results[i] = outcome
            qi, query, _claude_config_dir = jobs[i]
            expected = eval_set[qi].get("expected_skill", NONE)
            with lock:
                done += 1
                print(
                    format_run_progress(
                        done, len(jobs), query, outcome.route, expected, outcome.none_reason
                    ),
                    file=sys.stderr, flush=True,
                )

    fired: dict[int, list[str]] = {}
    none_reasons: dict[int, Counter] = {}
    for i, outcome in enumerate(results):
        qi = jobs[i][0]
        fired.setdefault(qi, []).append(outcome.route)
        if outcome.none_reason:
            none_reasons.setdefault(qi, Counter())[outcome.none_reason.value] += 1

    out = []
    passed = 0
    for qi, item in enumerate(eval_set):
        runs = fired.get(qi, [])
        majority = majority_route(runs)
        expected = item.get("expected_skill", NONE)
        ok = scored_pass(expected, majority)
        passed += int(ok)
        row = {
            "query": item["query"],
            "expected_skill": expected,
            "fired": runs,
            REPORT_NONE_REASONS_FIELD: dict(none_reasons.get(qi, Counter())),
            "majority": majority,
            "pass": ok,
            "note": item.get("note", ""),
        }
        if ARM_FIELD in item:
            row[ARM_FIELD] = item[ARM_FIELD]
        out.append(row)

    report = {
        "host": host.value,
        "model": args.model or "default",
        "runs_per_query": args.runs,
        "total": len(eval_set),
        "passed": passed,
        "failed": len(eval_set) - passed,
        "accuracy": round(passed / len(eval_set), 4) if eval_set else 0,
        "results": out,
    }
    Path(args.out).write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"\nAccuracy: {passed}/{len(eval_set)} = {report['accuracy']}", file=sys.stderr)


if __name__ == "__main__":
    try:
        main()
    except codex_login_pool.NoUsableCodexLoginError as error:
        # The job fails on its credentials, said plainly rather than as a traceback per worker.
        sys.exit(f"routing eval stopped: {error}")
