#!/usr/bin/env bash
# Spawn-free plumbing shared by every guardrail hook, sourced by the gate scripts and by
# guardrail-dispatch.sh. Hooks fire on every tool call, prompt and turn end in every open
# session, and on Windows each process start costs 50ms healthy and seconds under load, so
# everything on the "this event is irrelevant" path is a bash builtin: payload and state are
# read with `read`, matched with [[ =~ ]] and glob tests, and the session id is sanitised with
# parameter expansion. Node starts only once a gate's pre-filter says it could fire.
# src/test/guardrails/footprint caps this in CI.

[[ -n ${GUARDRAIL_LIB_LOADED:-} ]] && return 0
GUARDRAIL_LIB_LOADED=1

GUARDRAIL_PAYLOAD=""
GUARDRAIL_STATE_FILE=""
GUARDRAIL_STATE=""
GUARDRAIL_STATE_LOADED=""
GUARDRAIL_HAS_STATE=""
GUARDRAIL_FIELD_VALUE=""
GUARDRAIL_MUGGLE_WORK_MARKER=""
GUARDRAIL_TRANSCRIPT_TAIL=""
GUARDRAIL_TRANSCRIPT_TAIL_LOADED=""
GUARDRAIL_HAS_TRANSCRIPT_TAIL=""
GUARDRAIL_TRANSCRIPT_TAIL_SLICE=""
GUARDRAIL_OUTPUT_CANDIDATE=""
# How much of the transcript tail the Stop pre-filters that search it share; each slices what it needs.
GUARDRAIL_TRANSCRIPT_TAIL_BYTES=65536

guardrail_read_payload() {
  IFS= read -r -d '' GUARDRAIL_PAYLOAD || true
}

# Case-insensitive ERE over the whole payload. Unanchored, so it matches everything the
# per-line `grep -Eiq` it replaced did; an over-match only costs a Node start.
guardrail_payload_matches() {
  local pattern="$1"
  local matched=1
  shopt -s nocasematch
  [[ $GUARDRAIL_PAYLOAD =~ $pattern ]] && matched=0
  shopt -u nocasematch
  return "$matched"
}

# Sets GUARDRAIL_FIELD_VALUE to the first "<name>": "<string>" in the payload, still JSON-escaped;
# returns 1 when the payload carries no such string field.
guardrail_payload_field() {
  local field_pattern='"'"$1"'"[[:space:]]*:[[:space:]]*"(([^"\\]|\\.)*)"'
  GUARDRAIL_FIELD_VALUE=""
  [[ $GUARDRAIL_PAYLOAD =~ $field_pattern ]] || return 1
  GUARDRAIL_FIELD_VALUE="${BASH_REMATCH[1]}"
}

# Case-insensitive ERE over the named payload fields, joined with a space in the order given;
# the last argument is the pattern. A tool's output and a read file's contents never reach it,
# so text that merely mentions a trigger cannot start Node on a pre-filter meant for the
# command that ran, the path that was read or the prompt that was sent.
guardrail_fields_match() {
  local pattern="${!#}"
  local haystack=""
  local field_name
  for field_name in "${@:1:$#-1}"; do
    guardrail_payload_field "$field_name" && haystack+=" $GUARDRAIL_FIELD_VALUE"
  done
  local matched=1
  shopt -s nocasematch
  [[ $haystack =~ $pattern ]] && matched=0
  shopt -u nocasematch
  return "$matched"
}

# Sets GUARDRAIL_TRANSCRIPT_TAIL to the last GUARDRAIL_TRANSCRIPT_TAIL_BYTES of the payload's transcript, read once per
# process; returns 1 when the payload names no readable transcript. Bash cannot seek and reading a multi-MB transcript
# in-shell costs more than a tail, so this is the turn end's one spawn, shared by every pre-filter that searches it.
guardrail_read_transcript_tail() {
  if [[ -z $GUARDRAIL_TRANSCRIPT_TAIL_LOADED ]]; then
    GUARDRAIL_TRANSCRIPT_TAIL_LOADED=1
    local transcript_pattern='"transcript_path"[[:space:]]*:[[:space:]]*"([^"]*)"'
    [[ $GUARDRAIL_PAYLOAD =~ $transcript_pattern ]] || return 1
    local json_escaped_separator='\\'
    local transcript="${BASH_REMATCH[1]//"$json_escaped_separator"//}"
    [[ -f $transcript ]] || return 1
    # exec makes the substitution's subshell become tail: without it, the redirection keeps bash from exec'ing tail
    # in place, so the subshell forks it as a second process.
    GUARDRAIL_TRANSCRIPT_TAIL="$(exec tail -c "$GUARDRAIL_TRANSCRIPT_TAIL_BYTES" "$transcript" 2>/dev/null)"
    GUARDRAIL_HAS_TRANSCRIPT_TAIL=1
  fi
  [[ -n $GUARDRAIL_HAS_TRANSCRIPT_TAIL ]]
}

# Sets GUARDRAIL_TRANSCRIPT_TAIL_SLICE to the last $1 characters of the shared tail (all of it when
# shorter). Characters are at least as many bytes, so the slice covers the byte window a caller used to tail.
guardrail_transcript_tail_slice() {
  local slice_length="$1"
  if ((${#GUARDRAIL_TRANSCRIPT_TAIL} > slice_length)); then
    GUARDRAIL_TRANSCRIPT_TAIL_SLICE="${GUARDRAIL_TRANSCRIPT_TAIL:${#GUARDRAIL_TRANSCRIPT_TAIL}-slice_length}"
  else
    GUARDRAIL_TRANSCRIPT_TAIL_SLICE="$GUARDRAIL_TRANSCRIPT_TAIL"
  fi
}

# The home Node's os.homedir() resolves. HOME is right on macOS/Linux and most Git Bash
# setups; when it doesn't hold the state dir, USERPROFILE (C:\Users\x) is converted to its
# Git Bash form (/c/Users/x) in-shell rather than through cygpath.
guardrail_resolve_home() {
  GUARDRAIL_HOME="${HOME:-}"
  local profile="${USERPROFILE:-}"
  if [[ ! -d $GUARDRAIL_HOME/.muggle-ai && $profile == [A-Za-z]:* ]]; then
    local drive="${profile:0:1}"
    local rest="${profile:2}"
    # Lower-cased by lookup, not ${drive,,}: macOS ships bash 3.2.
    local upper_letters="ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    local lower_letters="abcdefghijklmnopqrstuvwxyz"
    local letters_before="${upper_letters%%"$drive"*}"
    if [[ $letters_before != "$upper_letters" ]]; then
      drive="${lower_letters:${#letters_before}:1}"
    fi
    GUARDRAIL_HOME="/${drive}${rest//\\//}"
  fi
}

# Whether the user's own preferences file sets key $1 to value $2. The shipped defaults are not read: a caller asks
# only about a value the user must have chosen themselves.
guardrail_user_preference_is() {
  guardrail_resolve_home
  local preferences_file="$GUARDRAIL_HOME/.muggle-ai/preferences.json"
  [[ -f $preferences_file ]] || return 1
  local preferences=""
  read -r -d '' preferences <"$preferences_file" || true
  local preference_pattern='"'"$1"'"[[:space:]]*:[[:space:]]*"'"$2"'"'
  [[ $preferences =~ $preference_pattern ]]
}

# Whether the user turned the update check off. Only their own file can: the shipped default is `always`.
guardrail_updates_disabled() {
  guardrail_user_preference_is checkForUpdates never
}

# Whether a Muggle skill was invoked in this session since the user's last prompt. Named as sessionState.ts names the
# marker MUGGLE_WORK_MARKER_SUFFIX describes; sets GUARDRAIL_MUGGLE_WORK_MARKER to its path.
guardrail_is_muggle_work_marked() {
  guardrail_resolve_state_file
  GUARDRAIL_MUGGLE_WORK_MARKER="${GUARDRAIL_STATE_FILE%.json}.muggle-work.json"
  [[ -s $GUARDRAIL_MUGGLE_WORK_MARKER ]]
}

# Whether chat questions and permission pauses are barred: the user set `chatQuestions=never` in their own file (the
# shipped default is `ask`) and the session is doing Muggle work — a Muggle skill since their last prompt, or a slot
# that could be active. A session not using Muggle keeps its host's questions and prompts.
guardrail_is_chat_question_barred() {
  guardrail_user_preference_is chatQuestions never || return 1
  guardrail_is_muggle_work_marked || guardrail_has_slot_candidate
}

# Starts session-maintenance.sh, found beside the calling hook in $1, once its stamp comes due. The upkeep stamps the
# epoch second it next comes due, so a call inside that window launches nothing. Without EPOCHSECONDS (bash before 5)
# it always launches and the upkeep's own markers decide. Every stream is redirected so the harness sees the hook
# finish without waiting on it, and it runs at the lowest priority so its npm and install work never starves the hooks
# of the turn it overlaps.
guardrail_start_due_upkeep() {
  local hook_dir="$1"
  local upkeep_priority=""
  command -v nice >/dev/null 2>&1 && upkeep_priority="nice -n 19"
  local maintenance_due_at=0
  local maintenance_stamp="${HOME}/.cache/muggle/session-maintenance-due"
  if [[ -f $maintenance_stamp ]]; then
    read -r maintenance_due_at <"$maintenance_stamp" || true
  fi
  case "$maintenance_due_at" in '' | *[!0-9]*) maintenance_due_at=0 ;; esac
  if [[ -z ${EPOCHSECONDS:-} ]] || ((EPOCHSECONDS >= maintenance_due_at)); then
    ${upkeep_priority} bash "${hook_dir}/session-maintenance.sh" <<<"$GUARDRAIL_PAYLOAD" >/dev/null 2>&1 &
  fi
}

# Sets GUARDRAIL_STATE_FILE to this session's guardrail state file, named as sessionState.ts names it.
guardrail_resolve_state_file() {
  local session_id_pattern='"session_id"[[:space:]]*:[[:space:]]*"([^"]*)"'
  local raw_session_id="unknown"
  if [[ $GUARDRAIL_PAYLOAD =~ $session_id_pattern ]] && [[ -n ${BASH_REMATCH[1]} ]]; then
    raw_session_id="${BASH_REMATCH[1]}"
  fi
  guardrail_resolve_home
  GUARDRAIL_STATE_FILE="$GUARDRAIL_HOME/.muggle-ai/guardrails/${raw_session_id//[^A-Za-z0-9_-]/_}.json"
}

# Sets TASTE_CHECK_DIR and TASTE_CHECK_STEM to the artifact check's directory and this session's files' common path,
# named as src/taste-check/check-paths.ts names them.
guardrail_resolve_taste_check_stem() {
  local session_id_pattern='"session_id"[[:space:]]*:[[:space:]]*"([^"]*)"'
  local raw_session_id="unknown"
  if [[ $GUARDRAIL_PAYLOAD =~ $session_id_pattern ]] && [[ -n ${BASH_REMATCH[1]} ]]; then
    raw_session_id="${BASH_REMATCH[1]}"
  fi
  guardrail_resolve_home
  TASTE_CHECK_DIR="$GUARDRAIL_HOME/.muggle-ai/taste-check"
  TASTE_CHECK_STEM="$TASTE_CHECK_DIR/${raw_session_id//[^A-Za-z0-9_-]/_}"
}

# Whether the user has a taste profile stored, at the path packages/mcps/src/shared/taste-profile/taste-paths.ts
# gives it. Without one the artifact check has no row to deliver or judge with, so its hooks journal nothing and
# start no process.
guardrail_has_stored_taste() {
  guardrail_resolve_home
  [[ -f $GUARDRAIL_HOME/.muggle-ai/taste/profile.json ]]
}

# Whether the user's home holds muggle-do's directory, where its session slots and chat ledgers live. A native
# Windows HOME is tested with forward slashes, which name the same directory.
guardrail_has_muggle_do_dir() {
  guardrail_resolve_home
  [[ -d ${GUARDRAIL_HOME//\\//}/.muggle-ai/muggle-do ]]
}

# Check before sourcing the output gate. The dispatcher and the gate share one
# payload, so reuse a hit instead of scanning the transcript twice. Only the
# TypeScript catalog decides which events to report.
guardrail_has_output_candidate() {
  [[ -n $GUARDRAIL_OUTPUT_CANDIDATE ]] && return 0
  if guardrail_payload_field hook_event_name && [[ $GUARDRAIL_FIELD_VALUE == UserPromptSubmit ]]; then
    guardrail_load_state && guardrail_state_has '"notifiedOutputEvents": [' && ! guardrail_state_has '"notifiedOutputEvents": []'
    return
  fi
  local text
  if guardrail_payload_field last_assistant_message; then
    text="$GUARDRAIL_FIELD_VALUE"
  else
    guardrail_read_transcript_tail || return 1
    text="$GUARDRAIL_TRANSCRIPT_TAIL"
  fi
  local candidate='commit|local|push|publish|(^|[^a-z])pr([^a-z]|$)|pull|e2e|browser|acceptance|watch|walkthrough'
  shopt -s nocasematch
  [[ $text =~ $candidate ]] && GUARDRAIL_OUTPUT_CANDIDATE=1
  shopt -u nocasematch
  [[ -n $GUARDRAIL_OUTPUT_CANDIDATE ]]
}

# Whether gate script $1 could fire on this event, decided before the dispatcher reads it. Each gate named here opens
# its guardrail_wants with the check it is paired with, so a gate whose check fails would answer no anyway; skipping it
# spares reading and parsing a gate the session cannot trigger, which is most of an irrelevant turn end's work. A gate
# not named is always read. src/test/guardrails/gate-prerequisites.test.ts holds each pairing to its gate's first check.
guardrail_gate_may_fire() {
  case $1 in
    guardrail-output-events.sh)
      guardrail_has_output_candidate
      ;;
    guardrail-e2e-gate.sh | guardrail-terminal-gate.sh | guardrail-watch-gate.sh | guardrail-build-followthrough-gate.sh | \
      guardrail-walkthrough-gate.sh | guardrail-stage-gate.sh | guardrail-debug-path-gate.sh)
      guardrail_load_state
      ;;
    guardrail-watch-follow-through-gate.sh | guardrail-build-after-design-gate.sh | guardrail-comment-reply-gate.sh)
      guardrail_has_muggle_do_dir
      ;;
    guardrail-capability-claim.sh)
      guardrail_is_muggle_work_marked
      ;;
    guardrail-taste-check.sh)
      guardrail_has_stored_taste
      ;;
    *)
      return 0
      ;;
  esac
}

# Loads this session's guardrail state once per process; returns 1 when the session has none.
guardrail_load_state() {
  if [[ -z $GUARDRAIL_STATE_LOADED ]]; then
    GUARDRAIL_STATE_LOADED=1
    guardrail_resolve_state_file
    if [[ -f $GUARDRAIL_STATE_FILE ]]; then
      GUARDRAIL_HAS_STATE=1
      IFS= read -r -d '' GUARDRAIL_STATE <"$GUARDRAIL_STATE_FILE" || true
    fi
  fi
  [[ -n $GUARDRAIL_HAS_STATE ]]
}

# Fixed-string test against the loaded state (which sessionState writes pretty-printed).
guardrail_state_has() {
  [[ $GUARDRAIL_STATE == *"$1"* ]]
}

# Whether the session opened a PR a gate covers: Muggle's own, or any once the user's own file sets preference $1 to
# `always`. Reads the state the caller loaded.
guardrail_has_covered_pr() {
  guardrail_state_has '"prsHandled"' && ! guardrail_state_has '"prsHandled": []' || return 1
  guardrail_state_has '"mugglePrs": [' && ! guardrail_state_has '"mugglePrs": []' && return 0
  guardrail_user_preference_is "$1" always
}

# Whether a slot's result.md records its PR merged or closed — slotFinalized.ts's rule. muggle-do seeds result.md
# when the PR opens, so a file with no Final state line, or a non-terminal one, leaves the slot live.
guardrail_slot_is_finalized() {
  local result_text=""
  [[ -f $1/result.md ]] || return 1
  IFS= read -r -d '' result_text <"$1/result.md" || true
  local final_state_pattern=$'(^|\n)\\*\\*Final state:\\*\\*[ \t]*(merged|closed)([^A-Za-z]|$)'
  local is_finalized=1
  shopt -s nocasematch
  [[ $result_text =~ $final_state_pattern ]] && is_finalized=0
  shopt -u nocasematch
  return "$is_finalized"
}

# Whether a muggle-do slot could be active for this event: one neither stopped nor finalized whose owner.json names
# the session, or whose slug names a directory on the hook's cwd (a cycle's worktree carries its slot's name). Looser
# than muggleSlotActivity.ts, which guardrails.mjs then applies to state.md, prs.json and the stage logs.
guardrail_has_slot_candidate() {
  local session_id="" cwd=""
  guardrail_payload_field session_id && session_id="$GUARDRAIL_FIELD_VALUE"
  local json_escaped_separator='\\'
  guardrail_payload_field cwd && cwd="${GUARDRAIL_FIELD_VALUE//"$json_escaped_separator"//}"
  guardrail_resolve_home
  # A backslash in a glob escapes the next character, so a native Windows HOME would match nothing.
  local sessions_dir="${GUARDRAIL_HOME//\\//}/.muggle-ai/muggle-do/sessions"
  local slot_dir slug owner_json
  for slot_dir in "$sessions_dir"/*/; do
    slot_dir="${slot_dir%/}"
    [[ $slot_dir == *.stopped ]] && continue
    guardrail_slot_is_finalized "$slot_dir" && continue
    slug="${slot_dir##*/}"
    [[ -n $cwd && "$cwd/" == *"/$slug/"* ]] && return 0
    [[ -n $session_id && -f $slot_dir/owner.json ]] || continue
    owner_json=""
    IFS= read -r -d '' owner_json <"$slot_dir/owner.json" || true
    [[ $owner_json == *"\"$session_id\""* ]] && return 0
  done
  return 1
}

# Whether the gate script calling this is the hook's own script — run by bash, or sourced by hook-entry.sh into the
# shell Claude Code started — rather than a gate guardrail-dispatch.sh sourced only to read its pre-filter.
guardrail_is_hook_script() {
  [[ ${BASH_SOURCE[1]} == "${MUGGLE_HOOK_SCRIPT:-$0}" ]]
}

# Claims this event's tool call for the calling launch; returns 1 when a sibling launch already holds it.
# Claude Code starts a hook once per `if` variant whose rule matches the call — every variant when it cannot
# parse the command — all at once and with the same payload, so without a claim one `gh pr create --body-file
# notes.md` would record and announce itself twice. The claim is a file created under noclobber, which bash
# opens O_EXCL, so exactly one concurrent launch wins it. A payload with no tool_use_id (a turn end, a host
# that sends none) has no sibling to race, and a claim that cannot be written leaves the call unclaimed:
# recording a call twice beats not recording it. Noclobber is put back as found, since hook-entry.sh may have
# sourced this into the shell Claude Code started.
guardrail_claim_tool_call() {
  local tool_use_id_pattern='"tool_use_id"[[:space:]]*:[[:space:]]*"([^"]+)"'
  [[ $GUARDRAIL_PAYLOAD =~ $tool_use_id_pattern ]] || return 0
  local claim_name="${BASH_REMATCH[1]//[^A-Za-z0-9_-]/_}"
  guardrail_payload_field hook_event_name && claim_name="${GUARDRAIL_FIELD_VALUE//[^A-Za-z0-9_-]/_}-$claim_name"
  guardrail_resolve_home
  local claims_dir="$GUARDRAIL_HOME/.muggle-ai/guardrails/claims"
  [[ -d $claims_dir ]] || mkdir -p "$claims_dir" 2>/dev/null
  local claim_file="$claims_dir/$claim_name"
  local is_create_failed=""
  local was_noclobber=""
  [[ -o noclobber ]] && was_noclobber=1
  set -C
  { : >"$claim_file"; } 2>/dev/null || is_create_failed=1
  [[ -n $was_noclobber ]] || set +C
  [[ -n $is_create_failed && -e $claim_file ]] && return 1
  return 0
}

# Runs guardrails.mjs on the payload. Never blocks a turn: any failure degrades to {}.
# A here-string rather than a pipe, so the fallback hears only Node's exit status: a pipe's writer dies of SIGPIPE
# when Node exits before reading all of its stdin, and pipefail would count that as Node failing and print a second
# {} after its answer. It also spares forking a subshell to write the payload.
guardrail_run_node() {
  local root="${CLAUDE_PLUGIN_ROOT:-${CURSOR_PLUGIN_ROOT:-}}"
  node "${root}/scripts/guardrails.mjs" "$@" <<<"$GUARDRAIL_PAYLOAD" 2>/dev/null || printf '{}'
}

# Runs guardrails.mjs for an asyncRewake companion, which answers through its stderr and exit status rather than
# stdout: exit 2 is what makes Claude Code wake the session with that stderr, so neither is swallowed here.
guardrail_run_rewake_node() {
  local root="${CLAUDE_PLUGIN_ROOT:-${CURSOR_PLUGIN_ROOT:-}}"
  node "${root}/scripts/guardrails.mjs" "$@" <<<"$GUARDRAIL_PAYLOAD"
}

# Runs the artifact check's bundle on the payload for a hook answer. Never blocks a turn: any failure degrades to {}.
guardrail_run_taste_check() {
  local root="${CLAUDE_PLUGIN_ROOT:-${CURSOR_PLUGIN_ROOT:-}}"
  node "${root}/scripts/taste-check.mjs" "$@" <<<"$GUARDRAIL_PAYLOAD" 2>/dev/null || printf '{}'
}

# Starts the artifact check's bundle on the payload in the background; every stream is redirected so the harness sees
# the hook finish without waiting on it.
guardrail_start_taste_check() {
  local root="${CLAUDE_PLUGIN_ROOT:-${CURSOR_PLUGIN_ROOT:-}}"
  node "${root}/scripts/taste-check.mjs" "$@" <<<"$GUARDRAIL_PAYLOAD" >/dev/null 2>&1 &
}

# Entry for a gate script executed directly: its guardrail_wants decides whether Node runs.
guardrail_run_standalone() {
  guardrail_read_payload
  if guardrail_wants; then
    declare -F guardrail_shell_verdict >/dev/null && guardrail_shell_verdict && return 0
    guardrail_run_node "$1"
  else
    printf '{}'
  fi
}
