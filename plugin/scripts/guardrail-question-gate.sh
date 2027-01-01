#!/usr/bin/env bash
set -uo pipefail

# Closing-question gate (Stop). While a muggle-do slot is active, a turn whose
# closing message ends on a question — its last line ends with `?` or opens with
# `needs input:` — is blocked until the question moves to the PR as a decision
# comment (`muggle decision post`). A decision posted this turn lets the turn end.
# Under `chatQuestions=never`, Muggle work with no slot is blocked until the turn ends on a
# report of the defaults taken and the decisions left open.
# Escalates, then releases after 3 blocks in a row.
#
# Synchronous (only a sync Stop hook can block the turn end) and fires on every
# turn end, so the slot check comes first and is bash builtins only; a session
# with no slot in play never reads its transcript. With one, the closing message
# is the payload's own copy when the host sends it, else the transcript tail,
# searched in-shell for a question mark closing a text or a `needs input:` line.
# Over-matching only costs a Node start. Degrades to {}.

guardrail_script_dir="${BASH_SOURCE[0]%/*}"
[[ $guardrail_script_dir == "${BASH_SOURCE[0]}" ]] && guardrail_script_dir=.
. "$guardrail_script_dir/guardrail-lib.sh"

GUARDRAIL_SUBCOMMAND="question-gate"

# A question mark followed only by markdown, whitespace or escaped newlines up to the end of a JSON string or of
# the text, or a `needs input:` line anywhere: a superset of questionGate.ts's last-line test.
question_gate_text_could_ask() {
  local question_pattern='\?([*_`[:space:]]|\\n)*("|$)|needs input:'
  local matched=1
  shopt -s nocasematch
  [[ $1 =~ $question_pattern ]] && matched=0
  shopt -u nocasematch
  return "$matched"
}

guardrail_wants() {
  guardrail_is_chat_question_barred || guardrail_has_slot_candidate || return 1
  if guardrail_payload_field last_assistant_message; then
    question_gate_text_could_ask "$GUARDRAIL_FIELD_VALUE"
    return
  fi
  local transcript_pattern='"transcript_path"[[:space:]]*:[[:space:]]*"([^"]*)"'
  [[ $GUARDRAIL_PAYLOAD =~ $transcript_pattern ]] || return 1
  local json_escaped_separator='\\'
  local transcript="${BASH_REMATCH[1]//"$json_escaped_separator"//}"
  [[ -f $transcript ]] || return 1
  local transcript_tail
  transcript_tail="$(exec tail -c 20000 "$transcript" 2>/dev/null)"
  # Only the last assistant entry carrying text is the closing message; earlier turns' questions are answered history.
  local assistant_pattern='"type":[[:space:]]*"assistant"'
  local text_part_pattern='"type":[[:space:]]*"text"'
  local transcript_line closing_entry=""
  while IFS= read -r transcript_line; do
    [[ $transcript_line =~ $assistant_pattern && $transcript_line =~ $text_part_pattern ]] && closing_entry="$transcript_line"
  done <<<"$transcript_tail"
  question_gate_text_could_ask "$closing_entry"
}

if guardrail_is_hook_script; then
  guardrail_run_standalone "$GUARDRAIL_SUBCOMMAND"
fi
