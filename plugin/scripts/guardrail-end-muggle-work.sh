#!/usr/bin/env bash
set -uo pipefail

# Muggle work ender (UserPromptSubmit). guardrail-skill-stages.sh marks the session
# as doing Muggle work when a Muggle skill is invoked; the user's next prompt ends
# it, so `chatQuestions=never` stops governing the session's questions and
# permission prompts once they move on. A prompt that invokes Muggle again is
# marked again by its skill. A background task's notification is not the user's
# prompt: work waiting on that task carries on.
#
# The marker is emptied here with a builtin redirect, so no event reaches Node and
# guardrail_wants always declines.

guardrail_script_dir="${BASH_SOURCE[0]%/*}"
[[ $guardrail_script_dir == "${BASH_SOURCE[0]}" ]] && guardrail_script_dir=.
. "$guardrail_script_dir/guardrail-lib.sh"

GUARDRAIL_SUBCOMMAND="end-muggle-work"

end_muggle_work_is_task_notification() {
  local prompt_key='"prompt"'
  local prompt_onward="${GUARDRAIL_PAYLOAD#*"$prompt_key"}"
  local notification_pattern='^[[:space:]]*:[[:space:]]*"([[:space:]]|\\[nrt])*<task-notification>'
  [[ ${prompt_onward:0:256} =~ $notification_pattern ]]
}

guardrail_wants() {
  if guardrail_is_muggle_work_marked && ! end_muggle_work_is_task_notification; then
    : >|"$GUARDRAIL_MUGGLE_WORK_MARKER"
  fi
  return 1
}

if guardrail_is_hook_script; then
  guardrail_run_standalone "$GUARDRAIL_SUBCOMMAND"
fi
