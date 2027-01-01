#!/usr/bin/env bash
set -uo pipefail

# Brain-leak gate (PreToolUse, Bash|PowerShell). Denies a push, or a pull request, issue, comment, review,
# release or API post, that would publish details of the user's private knowledge base where others can read them.
#
# Must stay synchronous — only a sync PreToolUse hook can deny. Most users connect no knowledge base, so the
# first check is for one, and the command is matched only after it: nothing else starts Node. The match is looser
# than the gate (any publishing word after gh, glab or git); guardrails.mjs makes the exact call.

guardrail_script_dir="${BASH_SOURCE[0]%/*}"
[[ $guardrail_script_dir == "${BASH_SOURCE[0]}" ]] && guardrail_script_dir=.
. "$guardrail_script_dir/guardrail-lib.sh"

GUARDRAIL_SUBCOMMAND="brain-leak-gate"

# Whether this machine ever connected or opened a knowledge base. One a repository's own instructions name is used
# without being saved, and leaves a copy or its wording; a damaged setting counts as connected.
guardrail_has_brain() {
  guardrail_resolve_home
  local data_dir="${GUARDRAIL_HOME//\\//}/.muggle-ai"
  [[ -d $data_dir/brain-quotes || -d $data_dir/brain-copies ]] && return 0
  [[ -f $data_dir/brain.json ]] || return 1
  local setting=""
  IFS= read -r -d '' setting <"$data_dir/brain.json" || true
  local connected_pattern='"kind"[[:space:]]*:[[:space:]]*"(folder|git)"'
  local whole_pattern='^[[:space:]]*\{.*\}[[:space:]]*$'
  [[ $setting =~ $connected_pattern || ! $setting =~ $whole_pattern ]]
}

guardrail_wants() {
  guardrail_fields_match command '(gh|glab)[^a-zA-Z0-9_-].*(create|new|edit|update|comment|note|review|close|reopen|merge|upload|api)|git[^a-zA-Z0-9_-].*push' \
    && guardrail_has_brain
}

if guardrail_is_hook_script; then
  guardrail_run_standalone "$GUARDRAIL_SUBCOMMAND"
fi
