#!/usr/bin/env bash
set -uo pipefail

# Cheap candidate filter only. The complete event list and all notices live in
# outputEvents.ts. Claude may omit the message, so share the dispatcher's tail.
guardrail_script_dir="${BASH_SOURCE[0]%/*}"
[[ $guardrail_script_dir == "${BASH_SOURCE[0]}" ]] && guardrail_script_dir=.
. "$guardrail_script_dir/guardrail-lib.sh"
GUARDRAIL_SUBCOMMAND="output-events"

guardrail_wants() {
  guardrail_has_output_candidate || return 1
}

if guardrail_is_hook_script; then
  guardrail_run_standalone "$GUARDRAIL_SUBCOMMAND"
fi
