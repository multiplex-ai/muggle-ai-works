#!/usr/bin/env bash
# usage-tap.sh <usage-file> [<status line command>]
#
# Claude Code hands its status line command the account's usage on stdin. Save
# that input for the watch, then run the user's own command on the same input.
# Builtins only up to there: a process costs 0.5 s or more on Windows.
IFS= read -r -d '' status_input
if [[ $status_input == *'"rate_limits"'* ]]; then
  { printf '%s' "$status_input" > "$1"; } 2>/dev/null
fi
[[ -n ${2-} ]] || exit 0
printf '%s' "$status_input" | bash -c "$2"
