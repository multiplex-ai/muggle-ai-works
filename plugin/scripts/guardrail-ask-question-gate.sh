#!/usr/bin/env bash
set -uo pipefail

# In-session question gate (PreToolUse, AskUserQuestion). While a muggle-do slot is
# active for the session or its working tree — an open PR, or a forward cycle not
# yet at Stage 8 — nobody is at the terminal to answer, and the watch service never
# wakes a session waiting on its user, so the question is denied and pointed at
# `muggle decision post`, which puts it on the PR. Under `chatQuestions=never` in
# the user's own preferences it is denied in every session and pointed at a
# best-effort default. Otherwise interactive skills still ask.
#
# Synchronous (only a sync PreToolUse hook can deny). The pre-filter is bash
# builtins only: the preferences file, then a glob over the slots for one this
# session owns or whose name is on the cwd. guardrails.mjs makes the exact call.
# Degrades to {}.

guardrail_script_dir="${BASH_SOURCE[0]%/*}"
[[ $guardrail_script_dir == "${BASH_SOURCE[0]}" ]] && guardrail_script_dir=.
. "$guardrail_script_dir/guardrail-lib.sh"

GUARDRAIL_SUBCOMMAND="ask-question-gate"

guardrail_wants() {
  guardrail_chat_questions_never || guardrail_has_slot_candidate
}

if guardrail_is_hook_script; then
  guardrail_run_standalone "$GUARDRAIL_SUBCOMMAND"
fi
