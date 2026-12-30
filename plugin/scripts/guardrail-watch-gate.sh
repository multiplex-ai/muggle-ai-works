#!/usr/bin/env bash
set -uo pipefail

# watcher-arm gate (Stop). When one of Muggle's PRs was opened this session — or
# any PR, once the user's own file sets autoWatchPR=always — but no watcher was
# armed for it, block the turn end and point at the Stage-8 hand-off (or the
# MUGGLE_WATCH_SKIP escape hatch). Mirrors guardrail-e2e-gate.sh: synchronous
# (only a sync Stop hook can block the turn end), fires on EVERY turn end, and
# pre-filters in shell so Node spawns only when a covered PR was opened this
# session and no skip was recorded. The real owed-vs-armed decision (a sessions/*/ slot scan)
# runs in guardrails.mjs. On the overwhelming majority of turns no such PR was
# opened and we return {} in-shell, never paying Node cold-start. A state file
# with PRs but no ownership record predates it: Node settles that once, so a PR
# with a watch stays covered. Degrades to {}.

guardrail_script_dir="${BASH_SOURCE[0]%/*}"
[[ $guardrail_script_dir == "${BASH_SOURCE[0]}" ]] && guardrail_script_dir=.
. "$guardrail_script_dir/guardrail-lib.sh"

GUARDRAIL_SUBCOMMAND="watch-gate"

guardrail_wants() {
  guardrail_load_state || return 1
  guardrail_state_has '"watchReleased": true' && return 1
  guardrail_state_has '"watchSkipped": true' && return 1
  guardrail_has_covered_pr autoWatchPR && return 0
  guardrail_state_has '"prsHandled": [' \
    && ! guardrail_state_has '"prsHandled": []' \
    && ! guardrail_state_has '"mugglePrs"'
}

if guardrail_is_hook_script; then
  guardrail_run_standalone "$GUARDRAIL_SUBCOMMAND"
fi
