#!/usr/bin/env bash
set -uo pipefail

# capability-claim gate (Stop). Catches the turn that tells the user an email- or
# login-gated flow can't be tested — the one class of blocker a managed login
# profile clears, with its live inbox, stored credentials, and CAPTCHA solver.
# Acts only during Muggle use: a session that never invoked Muggle since the
# user's last prompt ends here on one file test. Nudges once per session, then
# stays quiet.
#
# This must stay synchronous (only a sync Stop hook can block the turn end) and
# it fires on EVERY turn end, so the pre-filter has to be cheap. The claim lives
# in the assistant's prose. A payload carrying the closing message
# (`last_assistant_message` — Codex always sends it, Claude Code may) is
# searched in-shell; otherwise the filter greps the transcript tail for the
# detector's three word groups in-shell and spawns Node only on a hit. Node then applies
# the real per-sentence detector, which is what keeps a genuine SMS/TOTP limit
# from being "corrected". Over-matching here costs a needless spawn; it can
# never emit a spurious nudge. Degrades to {} so it never blocks on its own
# failure.

guardrail_script_dir="${BASH_SOURCE[0]%/*}"
[[ $guardrail_script_dir == "${BASH_SOURCE[0]}" ]] && guardrail_script_dir=.
. "$guardrail_script_dir/guardrail-lib.sh"

GUARDRAIL_SUBCOMMAND="capability-claim-gate"

# Whether the text holds all three word groups detectFalseCapabilityClaim needs in one sentence:
# an impossibility, a flow a managed profile clears, and a testing context. Each is a superset of
# its capabilityClaim.ts pattern, matched anywhere in the text, so it never drops a claim Node
# would catch. An impossibility word alone hits most turn ends, which say "can't" about anything.
# The apostrophe slot takes a curly quote as UTF-8 bytes or as the backslash-u2019 escape JSON may carry.
capability_claim_text_could_match() {
  local text="$1"
  local impossibility_pattern='can(.{1,3}|\\u2019)t|could ?n(.{1,3}|\\u2019)?t|unable to|no way to|not able to|untestable|unverifiable|not testable|impossible|infeasible|blocked from|no (local )?(mail|email|smtp) path'
  local cleared_flow_pattern='link|otp|code|password|verif|2fa|factor|inbox|mail|smtp|captcha|log ?in|logged|sign|auth|credential|sms|text|totp'
  local testing_context_pattern='e2e|end.to.end|test|verif|validat|automat|coverage|covered|exercis|reproduc|replay|script|muggle|playwright|cypress|selenium'
  local matched=1
  shopt -s nocasematch
  [[ $text =~ $impossibility_pattern && $text =~ $cleared_flow_pattern && $text =~ $testing_context_pattern ]] && matched=0
  shopt -u nocasematch
  return "$matched"
}

guardrail_wants() {
  guardrail_is_muggle_work_marked || return 1
  if guardrail_load_state && guardrail_state_has '"capabilityClaimNudged": true'; then
    return 1
  fi
  local closing_message_pattern='"last_assistant_message"[[:space:]]*:[[:space:]]*"'
  if [[ $GUARDRAIL_PAYLOAD =~ $closing_message_pattern ]]; then
    capability_claim_text_could_match "$GUARDRAIL_PAYLOAD"
    return
  fi
  # The turn end's shared transcript tail (guardrail-lib.sh); the claim is in the closing turn, so only its last
  # 20000 characters are searched.
  guardrail_read_transcript_tail || return 1
  guardrail_transcript_tail_slice 20000
  capability_claim_text_could_match "$GUARDRAIL_TRANSCRIPT_TAIL_SLICE"
}

if guardrail_is_hook_script; then
  guardrail_run_standalone "$GUARDRAIL_SUBCOMMAND"
fi
