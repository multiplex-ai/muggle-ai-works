#!/usr/bin/env bash
set -uo pipefail

# PR-opened guardrail (PostToolUse/Bash). When a `gh pr create`/`gh pr ready`
# just succeeded, record the PR and whose work it is, and for a PR the handoffs
# cover — Muggle's, or any the user's own preferences extend them to — reserve its
# walkthrough comment and ask for a muggle-pr-followup watcher. An ordinary PR is
# recorded in silence. Arming a watch makes a hand-made PR Muggle's, so the arm
# script is read here too. Decision logic lives in the bundled guardrails.mjs.
#
# This fires after EVERY Bash call, so a keyword pre-filter keeps Node off the hot
# path — only a `gh pr create|ready`, a `glab mr create|update` or a watch arm even
# reaches guardrails.mjs, which then confirms the command succeeded and extracts
# the URL. Degrades to {} so it never blocks.

guardrail_script_dir="${BASH_SOURCE[0]%/*}"
[[ $guardrail_script_dir == "${BASH_SOURCE[0]}" ]] && guardrail_script_dir=.
. "$guardrail_script_dir/guardrail-lib.sh"

GUARDRAIL_SUBCOMMAND="pr-opened"

guardrail_wants() {
  guardrail_fields_match command 'gh[[:space:]]+pr[[:space:]]+(create|ready)|glab[[:space:]]+mr[[:space:]]+(create|update)|pr-watch-arm\.sh'
}

if guardrail_is_hook_script; then
  guardrail_run_standalone "$GUARDRAIL_SUBCOMMAND"
fi
