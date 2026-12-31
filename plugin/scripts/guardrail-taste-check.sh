#!/usr/bin/env bash
set -uo pipefail

# Artifact check gate (Stop). When the turn ends with artifacts waiting to be judged, or violations of the user's
# taste standing, the check judges them and holds the agent until each is fixed or kept with a reason, releasing after
# three blocks on one batch.
#
# A judgment takes far longer than a synchronous hook's cap, so under Claude Code only the asyncRewake companion
# fires: it starts the check and wakes the agent with what stands. Codex has no companion, so its synchronous gate
# journals the turn's change set and asks the agent to run the check in the foreground. Either way the irrelevant turn
# end — no taste stored, no touch since the last check, nothing standing — is decided in shell with no process started.

guardrail_script_dir="${BASH_SOURCE[0]%/*}"
[[ $guardrail_script_dir == "${BASH_SOURCE[0]}" ]] && guardrail_script_dir=.
. "$guardrail_script_dir/guardrail-lib.sh"

GUARDRAIL_SUBCOMMAND="taste-check-gate"

guardrail_wants() {
  guardrail_has_stored_taste || return 1
  guardrail_resolve_taste_check_stem
  local is_due=""
  [[ -e $TASTE_CHECK_STEM.pending || -s $TASTE_CHECK_STEM.holding ]] && is_due=1
  if [[ ${MUGGLE_HOOK_HOST:-} == codex ]]; then
    [[ -n $is_due ]] && return 0
    # Codex's edits raise no event, so a git working directory may hold artifacts only the change set names.
    guardrail_payload_field cwd || return 1
    local json_escaped_separator='\\'
    local cwd_path="${GUARDRAIL_FIELD_VALUE//"$json_escaped_separator"//}"
    [[ -e $cwd_path/.git ]]
    return
  fi
  [[ ${MUGGLE_HOOK_SCRIPT:-$0} == *guardrail-rewake.sh ]] || return 1
  [[ -n $is_due ]]
}

if guardrail_is_hook_script; then
  guardrail_run_standalone "$GUARDRAIL_SUBCOMMAND"
fi
