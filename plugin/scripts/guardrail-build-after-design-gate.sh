#!/usr/bin/env bash
set -uo pipefail

# build-after-design gate (Stop). When a PR carrying a design spec merged in this
# chat — its chat-ledger record (~/.muggle-ai/muggle-do/chats/<session>.json) is
# flagged designSpec or titled [DESIGN] — autoBuildAfterDesign resolves to
# always, and a build it lists has no startedAt and no Stage 3 marker in its
# build slot, block the turn end and name the muggle-do dispatch that starts it.
# Merged designs once sat for weeks with no build because cleanup only suggested
# one. Released only by the build starting, the user's own HOLD BUILD #<pr-number>,
# or the preference set to ask or never.
#
# Synchronous (only a sync Stop hook can block the turn end) and fires on every
# turn end, so the pre-filter is bash builtins over this session's ledger alone:
# Node starts only while it holds a design record with a build not marked started.
# Degrades to {}.

guardrail_script_dir="${BASH_SOURCE[0]%/*}"
[[ $guardrail_script_dir == "${BASH_SOURCE[0]}" ]] && guardrail_script_dir=.
. "$guardrail_script_dir/guardrail-lib.sh"

GUARDRAIL_SUBCOMMAND="build-after-design-gate"

guardrail_wants() {
  guardrail_has_muggle_do_dir || return 1
  guardrail_payload_field session_id || return 1
  local session_id="$GUARDRAIL_FIELD_VALUE"
  [[ -n $session_id ]] || return 1
  guardrail_resolve_home
  # A backslash in a path escapes the next character in a test, so a native
  # Windows HOME is read with forward slashes, which name the same file.
  local ledger_file="${GUARDRAIL_HOME//\\//}/.muggle-ai/muggle-do/chats/$session_id.json"
  [[ -s $ledger_file ]] || return 1
  local ledger=""
  IFS= read -r -d '' ledger <"$ledger_file" || true
  [[ $ledger == *'"designSpec"'* || $ledger == *'[DESIGN]'* ]] || return 1
  local unstarted_pattern='"startedAt"[[:space:]]*:[[:space:]]*null'
  [[ $ledger =~ $unstarted_pattern || $ledger != *'"startedAt"'* ]]
}

if guardrail_is_hook_script; then
  guardrail_run_standalone "$GUARDRAIL_SUBCOMMAND"
fi
