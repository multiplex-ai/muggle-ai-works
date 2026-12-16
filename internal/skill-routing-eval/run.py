#!/usr/bin/env python3
"""One-command runner for the skill-routing eval.

Wraps router_eval.py + analyze.py with the operational lessons learned running
this by hand: one pooled sweep across every selected skill (so no worker idles
through a chunk's tail), a disconnect guard (re-run a positive skill that comes
back all-`none` in a fresh subprocess), aggregation, report generation, a
confirmation before a gate failure (side by side against the base ref's plugin
on a scoped run, a second measurement of the failing skills on a full sweep) —
plus an optional cache sync so `claude -p` tests the working-tree descriptions
rather than the installed copy.

The eval set and the recorded baselines live in a muggle-ai-brain checkout,
under eval/skill-routing-eval/: the one `--brain-dir` names, else
$MUGGLE_BRAIN_DIR, else ../muggle-ai-brain.

Usage:
    python internal/skill-routing-eval/run.py --all
    python internal/skill-routing-eval/run.py --skill muggle-status
    python internal/skill-routing-eval/run.py --all --sync-cache
    python internal/skill-routing-eval/run.py --all --host codex --sync-cache

`--sync-cache` copies this repo's plugin/skills/<skill>/SKILL.md over the
installed muggle plugin cache before running. Without it, the eval reflects
whatever is installed; with a description edit in the working tree but not the
cache, `claude -p` sees BOTH (the bare-name local skill and the cached
`muggle:` one) and results are unreliable — sync first when validating an edit.
Under `--host codex` it reinstalls the plugin from this checkout into
$CODEX_HOME instead, the tool-call tracer the Codex sessions need included.
"""

import argparse
import collections
import json
import os
import subprocess
import sys
from pathlib import Path

import codex_session
from eval_data import resolve_routing_data_dir
from eval_data_constants import BRAIN_DIR_ENV_VAR, EVAL_SET_FILENAME
from gate_constants import (
    BASELINE_FILENAME,
    BASELINE_SOURCE_FULL_SWEEP,
    CODEX_BASELINE_FILENAME,
    GATE_AGAINST_CONTROL_ARM,
    GATE_AGAINST_REMEASURED_BASELINE,
)
from pool_constants import DEFAULT_ROUTING_WORKERS, MAX_DISCONNECT_ATTEMPTS
from pool_types import SweepArm
from pooling import (
    pair_with_control,
    partition_results_by_skill,
    plan_pooled_items,
    resolve_disconnect_retries,
    rows_of_arm,
)
from regression_gate import (
    build_baseline,
    confirmation_skills,
    format_gate_report,
    is_failing,
    judge_confirmation,
    judge_run,
    load_baseline,
)
from route_types import Host
from scoring import NONE, scored_pass

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[1]  # internal/skill-routing-eval -> repo root
# Each host routes on its own model, so each is gated against its own recorded recall.
BASELINE_FILENAME_BY_HOST = {Host.CLAUDE_CODE: BASELINE_FILENAME, Host.CODEX: CODEX_BASELINE_FILENAME}
# Kept apart so a Codex run never overwrites the Claude report checked in under reports/run.
OUT_DIR_BY_HOST = {Host.CLAUDE_CODE: HERE / "reports" / "run", Host.CODEX: HERE / "reports" / "run-codex"}
ROUTER = HERE / "router_eval.py"
ANALYZE = HERE / "analyze.py"


def find_plugin_cache() -> Path | None:
    """Locate the installed muggle plugin (so we can sync descriptions into it)."""
    cfg = Path.home() / ".claude" / "plugins" / "installed_plugins.json"
    if not cfg.exists():
        return None
    data = json.loads(cfg.read_text(encoding="utf-8"))
    for key, installs in data.get("plugins", {}).items():
        if "muggle-works" in key or key.startswith("muggleai"):
            for inst in installs:
                p = Path(inst["installPath"])
                if (p / "skills").is_dir():
                    return p
    return None


def sync_cache(repo_root: Path, cache: Path) -> int:
    n = 0
    for skill_md in (repo_root / "plugin" / "skills").glob("*/SKILL.md"):
        dest = cache / "skills" / skill_md.parent.name / "SKILL.md"
        if dest.parent.is_dir():
            dest.write_text(skill_md.read_text(encoding="utf-8"), encoding="utf-8")
            n += 1
    return n


def run_chunk(
    items: list[dict], out_file: Path, repo_root: Path, runs: int, workers: int, timeout: int, host: Host
):
    chunk_file = out_file.with_suffix(".in.json")
    chunk_file.write_text(json.dumps(items, indent=2), encoding="utf-8")
    cmd = [
        sys.executable, str(ROUTER),
        "--eval-set", str(chunk_file), "--repo-root", str(repo_root),
        "--runs", str(runs), "--workers", str(workers), "--timeout", str(timeout),
        "--out", str(out_file), "--host", host.value,
    ]
    subprocess.run(cmd, check=True)
    return json.loads(out_file.read_text(encoding="utf-8"))


def has_no_coverage(skills: list[str], by_skill: dict) -> bool:
    return not any(by_skill.get(s) for s in skills)


def append_gate_section(md_path: Path, gate_lines: list[str]) -> None:
    """Add the gate's verdict lines to the posted report, which otherwise shows recall alone."""
    section = "\n## Regression gate\n\n```\n" + "\n".join(gate_lines) + "\n```\n"
    with md_path.open("a", encoding="utf-8") as report:
        report.write(section)


def main():
    ap = argparse.ArgumentParser(description="Run the skill-routing eval (chunked, guarded).")
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--all", action="store_true", help="run every skill chunk (default)")
    g.add_argument("--skill", help="run only this expected_skill chunk")
    g.add_argument("--skills", help="comma-separated subset of expected_skills to run (e.g. the skills changed in a PR)")
    ap.add_argument("--runs", type=int, default=3)
    ap.add_argument("--workers", type=int, default=DEFAULT_ROUTING_WORKERS, help="parallel claude sessions across the pooled sweep; router_eval's per-run throttle retry + shared backoff make higher values safe")
    ap.add_argument("--timeout", type=int, default=200)
    ap.add_argument("--out-dir", help="where the reports go; defaults to reports/run, or reports/run-codex under --host codex")
    ap.add_argument("--repo-root", default=str(REPO_ROOT))
    ap.add_argument("--brain-dir", help=f"the muggle-ai-brain checkout holding the eval set and baselines; defaults to ${BRAIN_DIR_ENV_VAR}, then ../muggle-ai-brain")
    ap.add_argument("--sync-cache", action="store_true", help="copy working-tree descriptions into the installed plugin cache first")
    # Off by default, so dev runs stay informational and never fail the process.
    ap.add_argument("--gate", action="store_true", help="CI gate: exit 1 if a skill regressed against the recorded baseline or collapsed")
    ap.add_argument("--baseline", help=f"recorded per-skill baseline the gate compares against; defaults to the brain checkout's {BASELINE_FILENAME}, or its {CODEX_BASELINE_FILENAME} under --host codex")
    ap.add_argument("--host", choices=[host.value for host in Host], default=Host.CLAUDE_CODE.value, help="the agent CLI the sessions run in")
    ap.add_argument("--record-baseline", help="write this run's per-skill tallies to PATH as a baseline candidate (full sweeps only)")
    ap.add_argument("--control-config-dir", help="a Claude config dir with the base ref's plugin installed; before the gate fails, it re-measures the failing skills against that plugin side by side and fails only if the drop survives")
    args = ap.parse_args()

    if args.record_baseline and (args.skill or args.skills):
        print("--record-baseline needs a full sweep; a scoped run would drop every skill it did not measure", file=sys.stderr)
        sys.exit(2)

    host = Host(args.host)
    if args.control_config_dir and host is Host.CODEX:
        print("--control-config-dir names a Claude config dir; a Codex session takes its plugin from CODEX_HOME", file=sys.stderr)
        sys.exit(2)
    repo_root = Path(args.repo_root).resolve()
    out_dir = Path(args.out_dir) if args.out_dir else OUT_DIR_BY_HOST[host]
    out_dir.mkdir(parents=True, exist_ok=True)
    combined_label = f"{host.value} (run.py)"

    if args.sync_cache and host is Host.CODEX:
        codex_home = os.environ.get("CODEX_HOME")
        if not codex_home:
            print("--sync-cache under --host codex needs CODEX_HOME set to the eval's Codex home", file=sys.stderr)
            sys.exit(2)
        codex_session.prepare_codex_home(Path(codex_home), os.environ.get("CODEX_BIN", "codex"), REPO_ROOT)
        print(f"reinstalled the plugin from {REPO_ROOT} -> {codex_home}", file=sys.stderr)
    elif args.sync_cache:
        cache = find_plugin_cache()
        if not cache:
            print("WARNING: could not find installed muggle plugin cache; skipping sync", file=sys.stderr)
        else:
            n = sync_cache(repo_root, cache)
            print(f"synced {n} descriptions -> {cache}", file=sys.stderr)

    routing_data_dir = resolve_routing_data_dir(args.brain_dir)
    eval_set_path = routing_data_dir / EVAL_SET_FILENAME
    if not eval_set_path.exists():
        print(
            f"no eval set at {eval_set_path} — pass --brain-dir or set {BRAIN_DIR_ENV_VAR} to a muggle-ai-brain checkout",
            file=sys.stderr,
        )
        sys.exit(2)
    eval_set = json.loads(eval_set_path.read_text(encoding="utf-8"))
    by_skill = collections.defaultdict(list)
    for item in eval_set:
        by_skill[item.get("expected_skill", NONE)].append(item)

    if args.skill:
        skills = [args.skill]
    elif args.skills:
        skills = [s.strip() for s in args.skills.split(",") if s.strip()]
    else:
        skills = sorted(by_skill)

    # A PR that only touches skills with no positive queries in the eval-set
    # (e.g. muggle-do) has nothing to route-test. Skip cleanly with a posted note
    # rather than running zero chunks and hitting analyze.py's empty-input path —
    # re-running would never help, so this must not red the check.
    if has_no_coverage(skills, by_skill):
        missing = ", ".join(skills) or "(none)"
        msg = (
            f"No routing queries cover the requested skill(s): {missing}. "
            "The eval-set has no positive queries for them, so there is nothing "
            "to evaluate — passing."
        )
        print(msg, file=sys.stderr)
        combined = {"model": combined_label, "runs_per_query": args.runs, "results": []}
        (out_dir / "combined.json").write_text(json.dumps(combined, indent=2), encoding="utf-8")
        (out_dir / "combined.md").write_text("# Router eval report\n\n- " + msg + "\n", encoding="utf-8")
        print(f"Report: {out_dir / 'combined.md'}", file=sys.stderr)
        return

    for uncovered in [s for s in skills if not by_skill.get(s)]:
        print(f"!! no queries for '{uncovered}'", file=sys.stderr)

    planned = plan_pooled_items(skills, by_skill)
    print(
        f"== pooled sweep: {len(planned)} queries x {args.runs} runs, {args.workers} workers ==",
        file=sys.stderr,
    )
    pooled = run_chunk(planned, out_dir / "chunk_pooled.json", repo_root, args.runs, args.workers, args.timeout, host)

    def rerun_skill(skill: str) -> list[dict]:
        """One skill's queries alone, in a fresh subprocess that usually reconnects."""
        rep = run_chunk(by_skill[skill], out_dir / f"chunk_{skill}.json", repo_root, args.runs, args.workers, args.timeout, host)
        return rep["results"]

    def announce_retry(skill: str, attempt: int, limit: int) -> None:
        print(f"   {skill} came back 0% — retry {attempt}/{limit} (suspected MCP disconnect)", file=sys.stderr)

    grouped, flagged = resolve_disconnect_retries(
        partition_results_by_skill(pooled["results"], skills),
        rerun_skill,
        on_retry=announce_retry,
    )
    for skill in flagged:
        print(
            f"   {skill} still 0% after {MAX_DISCONNECT_ATTEMPTS} tries — flagged suspected-disconnect (inconclusive)",
            file=sys.stderr,
        )
    all_results = [row for skill in skills for row in grouped.get(skill, [])]

    combined = {"model": combined_label, "runs_per_query": args.runs, "results": all_results}
    combined_path = out_dir / "combined.json"
    combined_path.write_text(json.dumps(combined, indent=2), encoding="utf-8")
    md_path = out_dir / "combined.md"
    subprocess.run([sys.executable, str(ANALYZE), "report", "--in", str(combined_path), "--out", str(md_path)], check=True)

    # Suspected-disconnect chunks are inconclusive, not failures. A persistent
    # all-`none` chunk is an MCP-disconnect artifact (the preflight already proved
    # routing works, and genuine description regressions surface as partial recall,
    # not a flat 0%). Exclude them from the gate so infra flake can't red the eval —
    # a real routing regression still shows as verified accuracy below the bar.
    flagged_set = set(flagged)
    verified = [r for r in all_results if r["expected_skill"] not in flagged_set]
    total = len(verified)
    passed = sum(1 for r in verified if scored_pass(r["expected_skill"], r["majority"]))
    accuracy = passed / total if total else 0.0
    print(f"\nDone. verified {passed}/{total} = {accuracy:.1%}", file=sys.stderr)
    if flagged:
        print(f"Inconclusive (suspected-disconnect, excluded — re-run to verify): {', '.join(flagged)}", file=sys.stderr)
    print(f"Report: {md_path}", file=sys.stderr)

    if args.record_baseline:
        # Inconclusive chunks would be recorded as a 0% baseline that every later
        # run then trivially beats, so record only what was actually measured.
        candidate = build_baseline(verified, args.runs, BASELINE_SOURCE_FULL_SWEEP)
        Path(args.record_baseline).write_text(json.dumps(candidate, indent=2) + "\n", encoding="utf-8")
        print(f"Baseline candidate: {args.record_baseline}", file=sys.stderr)

    if not args.gate:
        return

    baseline_path = Path(args.baseline) if args.baseline else routing_data_dir / BASELINE_FILENAME_BY_HOST[host]
    if not baseline_path.exists():
        print(f"GATE FAILED: no recorded baseline at {baseline_path} — nothing to compare this run against", file=sys.stderr)
        sys.exit(1)
    if total == 0:
        print("GATE FAILED: no chunk could be verified (all suspected-disconnect) — infra failure, re-run", file=sys.stderr)
        sys.exit(1)

    gate_lines: list[str] = []

    def report_gate(lines: list[str]) -> None:
        for line in lines:
            print(line, file=sys.stderr)
        gate_lines.extend(lines)

    run_verdict = judge_run(all_results, load_baseline(baseline_path), flagged_set)
    report_gate(format_gate_report(run_verdict))
    if flagged:
        report_gate([f"{len(flagged)} chunk(s) inconclusive and ungated — re-run to verify them."])
    failing = is_failing(run_verdict)

    if failing and args.control_config_dir:
        skills_to_confirm = confirmation_skills(run_verdict)
        report_gate([
            f"Confirming {', '.join(skills_to_confirm)} against the base ref's plugin, measured side by side "
            "— the failure stands only if the drop survives."
        ])
        paired = pair_with_control(plan_pooled_items(skills_to_confirm, by_skill), args.control_config_dir)
        print(
            f"== confirmation sweep: {len(paired)} queries x {args.runs} runs, {args.workers} workers ==",
            file=sys.stderr,
        )
        confirmation = run_chunk(
            paired, out_dir / "chunk_confirmation.json", repo_root, args.runs, args.workers, args.timeout, host
        )["results"]
        confirmation_verdict = judge_confirmation(
            rows_of_arm(confirmation, SweepArm.CANDIDATE),
            rows_of_arm(confirmation, SweepArm.CONTROL),
            skills_to_confirm,
        )
        report_gate(format_gate_report(confirmation_verdict, GATE_AGAINST_CONTROL_ARM))
        failing = is_failing(confirmation_verdict)
    elif failing:
        # With no control arm (a full sweep gates the harness itself), one bad
        # stretch of model time is indistinguishable from a regression, so the
        # failing skills are measured once more. A harness or description
        # regression reproduces; an unlucky draw does not.
        skills_to_confirm = confirmation_skills(run_verdict)
        report_gate([
            f"Re-measuring {', '.join(skills_to_confirm)} against the recorded baseline "
            "— the failure stands only if it reproduces."
        ])
        remeasured_items = plan_pooled_items(skills_to_confirm, by_skill)
        print(
            f"== re-measure sweep: {len(remeasured_items)} queries x {args.runs} runs, {args.workers} workers ==",
            file=sys.stderr,
        )
        remeasured = run_chunk(
            remeasured_items, out_dir / "chunk_remeasure.json", repo_root, args.runs, args.workers, args.timeout, host
        )["results"]
        remeasure_verdict = judge_run(remeasured, load_baseline(baseline_path), flagged_set)
        report_gate(format_gate_report(remeasure_verdict, GATE_AGAINST_REMEASURED_BASELINE))
        failing = is_failing(remeasure_verdict)

    append_gate_section(md_path, gate_lines)
    if failing:
        sys.exit(1)


if __name__ == "__main__":
    main()
