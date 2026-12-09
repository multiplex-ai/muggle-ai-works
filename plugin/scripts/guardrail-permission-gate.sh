#!/usr/bin/env bash
set -uo pipefail

# Permission-prompt gate (PermissionRequest). Under `chatQuestions=never` in the
# user's own preferences, the host's permission prompt for a tool call is answered
# with allow, so the session never pauses on one. Any other value, or no file,
# leaves the prompt to the user.
#
# Synchronous (the prompt waits on the answer). The verdict is printed in-shell:
# a Node cold start can outlast the hook's cap, and a dropped answer is the very
# pause this gate exists to remove. guardrails.mjs's permission-gate gives the
# same answer for a run that reaches Node. Degrades to {}.

guardrail_script_dir="${BASH_SOURCE[0]%/*}"
[[ $guardrail_script_dir == "${BASH_SOURCE[0]}" ]] && guardrail_script_dir=.
. "$guardrail_script_dir/guardrail-lib.sh"

GUARDRAIL_SUBCOMMAND="permission-gate"

guardrail_wants() {
  guardrail_chat_questions_never
}

guardrail_shell_verdict() {
  printf '%s' '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}'
}

if guardrail_is_hook_script; then
  guardrail_run_standalone "$GUARDRAIL_SUBCOMMAND"
fi
