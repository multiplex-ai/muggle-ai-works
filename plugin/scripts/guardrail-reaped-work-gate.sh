#!/usr/bin/env bash
set -uo pipefail

# reaped-work gate (Stop). When Claude Code's low-memory reaper killed this
# session's background work — a task notification with <status>killed</status>
# and a "low on memory" summary — and no background launch (a run_in_background
# shell command, or a Monitor) followed it, block the turn end: restart the work
# now, or start wait-for-free-memory.mjs in the background and restart it when
# that exits. The notice says to start it again only when asked; sessions obeyed
# it and left servers and watchers stopped, while the user's standing rule is
# that the ask is already given. Released only by the background launch or the
# user's own HOLD REAPED WORK.
#
# Synchronous (only a sync Stop hook can block the turn end) and fires on every
# turn end, so the pre-filter is bash builtins over the turn end's shared
# transcript tail, which the capability-claim gate reads too, plus the state
# file once a block is recorded, so the gate keeps firing after the notice
# scrolls out of that tail. Node starts only when either holds. Degrades to {}.

guardrail_script_dir="${BASH_SOURCE[0]%/*}"
[[ $guardrail_script_dir == "${BASH_SOURCE[0]}" ]] && guardrail_script_dir=.
. "$guardrail_script_dir/guardrail-lib.sh"

GUARDRAIL_SUBCOMMAND="reaped-work-gate"

guardrail_wants() {
  local recorded_block_pattern='"reapedWorkBlockCount":[[:space:]]*[1-9]'
  if guardrail_load_state && guardrail_state_has '"reapedWorkBlockCount": ' && [[ $GUARDRAIL_STATE =~ $recorded_block_pattern ]]; then
    return 0
  fi
  guardrail_read_transcript_tail || return 1
  [[ $GUARDRAIL_TRANSCRIPT_TAIL == *"<status>killed</status>"* && $GUARDRAIL_TRANSCRIPT_TAIL == *"low on memory"* ]]
}

if guardrail_is_hook_script; then
  guardrail_run_standalone "$GUARDRAIL_SUBCOMMAND"
fi
