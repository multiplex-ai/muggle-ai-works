#!/usr/bin/env bash
set -uo pipefail

# Lease-bypass gate (PreToolUse, Write/Edit/MultiEdit and Bash/PowerShell). Denies a write that would
# keep local services alive past their stack lease: marking a service prepare launched `external: true`
# in its tracking file (~/.muggle-ai/prepare/running/*.json), or moving a running service's `startedAt`
# forward. Such a write leaves servers up with no job on them.
#
# Must stay synchronous — only a sync PreToolUse hook can deny — and it fires on every file write, so a
# pre-filter on the written path and the shell command keeps Node off the hot path: only a call naming
# the tracking directory reaches guardrails.mjs, which makes the exact call. The match is loose on
# purpose (JSON escapes a Windows separator as `\\`); an over-match costs one Node start. Degrades to {}.

guardrail_script_dir="${BASH_SOURCE[0]%/*}"
[[ $guardrail_script_dir == "${BASH_SOURCE[0]}" ]] && guardrail_script_dir=.
. "$guardrail_script_dir/guardrail-lib.sh"

GUARDRAIL_SUBCOMMAND="lease-bypass-gate"

guardrail_wants() {
  guardrail_fields_match file_path command 'prepare.{1,6}running'
}

if guardrail_is_hook_script; then
  guardrail_run_standalone "$GUARDRAIL_SUBCOMMAND"
fi
