#!/usr/bin/env bash
set -uo pipefail

# Artifact recorder for the taste check (PostToolUse). Every artifact the agent makes is journaled with no model call
# and, in shell, with no process started: a file a file tool wrote, a shell command that names an output file or
# publishes to a code host, a local Muggle run. src/taste-check folds the journal into the session's artifacts when it
# checks them, at the end of the turn or after an artifact has been quiet for the quiet period.
#
# Run as the file tools' own hook, it also answers the touch: on the first file of an extension this session, Node
# delivers that discipline's rows, and findings a background check left wait here for the next tool result. Sourced by
# guardrail-dispatch.sh for the shell and Muggle run events, its pre-filter journals the event, starts a due quiet
# check in the background, and fires only when findings wait to be delivered. A user with no taste stored gets none
# of it: both entries end at that one file test.

guardrail_script_dir="${BASH_SOURCE[0]%/*}"
[[ $guardrail_script_dir == "${BASH_SOURCE[0]}" ]] && guardrail_script_dir=.
. "$guardrail_script_dir/guardrail-lib.sh"

GUARDRAIL_SUBCOMMAND="taste-check-deliver"

# Seconds an artifact stays untouched before the background check judges it; constants.ts holds the same bound.
TASTE_CHECK_QUIET_SECONDS=300

# Appends one event to the session's journal and marks a check due; $1 is the event's own JSON fields.
taste_artifact_journal() {
  if [[ ! -d $TASTE_CHECK_DIR ]]; then
    mkdir -p "$TASTE_CHECK_DIR" 2>/dev/null || return 0
  fi
  local event_fields="$1"
  guardrail_payload_field cwd && event_fields+=',"cwd":"'"$GUARDRAIL_FIELD_VALUE"'"'
  guardrail_payload_field tool_use_id && event_fields+=',"toolUseId":"'"$GUARDRAIL_FIELD_VALUE"'"'
  printf '{%s,"at":%s}\n' "$event_fields" "${EPOCHSECONDS:-0}" >>"$TASTE_CHECK_STEM.events.jsonl" 2>/dev/null
  : >"$TASTE_CHECK_STEM.pending" 2>/dev/null
  if [[ -n ${EPOCHSECONDS:-} && ! -e $TASTE_CHECK_STEM.quiet-due ]]; then
    printf '%s' "$((EPOCHSECONDS + TASTE_CHECK_QUIET_SECONDS))" >"$TASTE_CHECK_STEM.quiet-due" 2>/dev/null
  fi
}

# Journals a shell command that may have made an artifact: an output file named by a flag, a redirection, a write
# cmdlet or a renderer's last argument, or text published to a code host. Redirections that only silence or merge
# streams are no artifact. The renderers are TASTE_LAST_ARGUMENT_OUTPUT_PROGRAMS in src/taste-check/constants.ts.
taste_artifact_journal_command() {
  guardrail_payload_field command || return 0
  local command_text="$GUARDRAIL_FIELD_VALUE"
  local redirect_text="${command_text//[0-9&]>\/dev\/null/}"
  redirect_text="${redirect_text//>\/dev\/null/}"
  redirect_text="${redirect_text//[0-9]>&[0-9]/}"
  redirect_text="${redirect_text//>&[0-9]/}"
  redirect_text="${redirect_text//[0-9]>\$null/}"
  redirect_text="${redirect_text//->/}"
  redirect_text="${redirect_text//=>/}"
  local publish_pattern='(^|[^[:alnum:]_-])(gh|glab)[[:space:]]+(pr|mr|issue|release|api)[[:space:]]'
  local output_pattern='(^|[[:space:]])(-o|--output|--out|--outfile|--output-file|-OutFile|-FilePath)([[:space:]]|=)|Out-File|Set-Content|Add-Content|\|[[:space:]]*tee[[:space:]]'
  local render_pattern='(^|[[:space:];&|(/\\])(ffmpeg|magick|convert|remotion)(\.exe)?[[:space:]]'
  local is_artifact_command=""
  shopt -s nocasematch
  if [[ $command_text =~ $publish_pattern || $command_text =~ $output_pattern || $command_text =~ $render_pattern || $redirect_text == *">"* ]]; then
    is_artifact_command=1
  fi
  shopt -u nocasematch
  [[ -n $is_artifact_command ]] || return 0
  local url_fields=""
  local url_pattern='https?://[^[:space:]"<>\\]+/(pull|issues|merge_requests|releases)/[^[:space:]"<>\\]+'
  if guardrail_payload_field stdout || guardrail_payload_field tool_response; then
    [[ $GUARDRAIL_FIELD_VALUE =~ $url_pattern ]] && url_fields=',"url":"'"${BASH_REMATCH[0]}"'"'
  fi
  taste_artifact_journal '"source":"Command","command":"'"$command_text"'"'"$url_fields"
}

# Journals a local Muggle run, whose screens are judged once the run has saved them.
taste_artifact_journal_local_run() {
  guardrail_payload_field tool_name || return 0
  local local_run_tool_pattern='muggle[-_]local[-_]execute[-_](test[-_]generation|replay)'
  [[ $GUARDRAIL_FIELD_VALUE =~ $local_run_tool_pattern ]] || return 0
  local run_id_pattern='runId\\*"?[[:space:]]*[:=][[:space:]]*\\*"?([A-Za-z0-9_-]{6,})'
  [[ $GUARDRAIL_PAYLOAD =~ $run_id_pattern ]] || return 0
  taste_artifact_journal '"source":"LocalRun","runId":"'"${BASH_REMATCH[1]}"'"'
}

# Starts the background check once the quiet period of the oldest unjudged touch has passed. The due time moves on
# first, so tool calls during the check start no second one.
taste_artifact_start_due_quiet_check() {
  [[ -n ${EPOCHSECONDS:-} && -f $TASTE_CHECK_STEM.quiet-due ]] || return 0
  local quiet_due_at=0
  read -r quiet_due_at <"$TASTE_CHECK_STEM.quiet-due" || true
  case "$quiet_due_at" in '' | *[!0-9]*) quiet_due_at=0 ;; esac
  ((EPOCHSECONDS >= quiet_due_at)) || return 0
  printf '%s' "$((EPOCHSECONDS + TASTE_CHECK_QUIET_SECONDS))" >"$TASTE_CHECK_STEM.quiet-due" 2>/dev/null
  guardrail_start_taste_check quiet
}

guardrail_wants() {
  guardrail_has_stored_taste || return 1
  guardrail_resolve_taste_check_stem
  taste_artifact_journal_command
  taste_artifact_journal_local_run
  taste_artifact_start_due_quiet_check
  [[ -s $TASTE_CHECK_STEM.undelivered ]]
}

if guardrail_is_hook_script; then
  guardrail_read_payload
  if ! guardrail_has_stored_taste; then
    printf '{}'
    exit 0
  fi
  guardrail_resolve_taste_check_stem
  if guardrail_payload_field file_path || guardrail_payload_field notebook_path; then
    touched_path="$GUARDRAIL_FIELD_VALUE"
    taste_artifact_journal '"source":"FileTool","path":"'"$touched_path"'"'
    taste_artifact_start_due_quiet_check
    touched_name="${touched_path##*/}"
    touched_name="${touched_name##*\\}"
    touched_extension=""
    [[ $touched_name == *.* ]] && touched_extension="${touched_name##*.}"
    touched_extension="${touched_extension//[^A-Za-z0-9]/}"
    # Named as markTasteCheckExtensionTouched names it.
    if [[ -e $TASTE_CHECK_STEM.touched/${touched_extension:-_none} && ! -s $TASTE_CHECK_STEM.undelivered ]]; then
      printf '{}'
      exit 0
    fi
    guardrail_run_taste_check touch
    exit 0
  fi
  printf '{}'
fi
