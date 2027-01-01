#!/usr/bin/env bash

# Self-termination guards for the muggle-pr-followup watch loop. Sourced by the
# per-slot watch.sh that arm-watcher writes, and the single source of truth for
# the two conditions that stop a watcher from leaking across sessions.
#
# A bare `while true` monitor leaks on Windows: the OS does not stop a detached
# Git Bash loop when the Claude session that launched it ends, so orphaned
# watchers accumulate and each keeps spawning gh calls forever. Three guards bound
# that, and together with arm-watcher's pre-arm dedup keep at most one live
# watcher per PR:
#
#   watcher_superseded    — <slot>/watch.pid holds the PID of the watcher that
#                           owns the slot. A loop whose PID no longer matches has
#                           been replaced by a newer arm and must exit.
#   watcher_window_elapsed — a loop run under a Monitor exits once it has run for
#                           its window, before the Monitor that owns its stdout
#                           ends. It announces the exit so the owning session
#                           re-arms. Off unless MUGGLE_PR_WATCH_MONITOR_WINDOW is set.
#   watcher_lifetime_exceeded — a loop exits after MUGGLE_PR_WATCH_MAX_LIFETIME
#                           regardless, so an orphan nothing supersedes still dies
#                           on its own; reconcile re-arms an open PR inside a live
#                           session.
#
# A merged PR ends its watch too, unless watcher_post_merge_watch_state reads
# `polling`: its build decision is still open and the watch outlives the merge
# for that decision alone.

# Seconds a watch loop may live. 0 means unbounded — the `never` setting of the
# watcherLifetime preference.
MUGGLE_PR_WATCH_MAX_LIFETIME="${MUGGLE_PR_WATCH_MAX_LIFETIME:-604800}"
MUGGLE_PR_WATCH_POLL_INTERVAL="${MUGGLE_PR_WATCH_POLL_INTERVAL:-60}"
# Seconds one loop process runs before handing the watch back for a fresh arm.
# Only a loop run under a Monitor needs one: the Monitor tool stops reading after
# 1800s without stopping the process, so such a loop must end itself first, and
# every hand-back costs the session a model turn. The watch runs as a background
# shell, which has no cap and wakes the session only when the loop exits, so the
# default is 0, unbounded.
MUGGLE_PR_WATCH_MONITOR_WINDOW="${MUGGLE_PR_WATCH_MONITOR_WINDOW:-0}"
# Consecutive failed fetches before a loop gives up. A watcher must ride through
# a GitHub / network outage — an observed drop lasted ~8 minutes — not die and
# leave the PR unwatched until its owning session next starts. With the backoff, 60
# spans hours; only a genuinely persistent unreachable slot (deleted repo,
# revoked auth) exhausts it.
MUGGLE_PR_WATCH_MAX_FETCH_FAILURES="${MUGGLE_PR_WATCH_MAX_FETCH_FAILURES:-60}"

# Seconds a loop will wait for the arming session to write watch-watermark.env
# before giving up. The loop cannot evaluate a single wake condition without it,
# so an unseeded slot is a watcher that will never report anything — and one that
# looks perfectly healthy while it does nothing, because it still holds its PID
# lease and still touches its heartbeat. Arming writes the file in the same turn
# it starts the loop, so anything past a couple of minutes means the arming
# sequence was not followed and the watch is inert.
MUGGLE_PR_WATCH_MAX_UNSEEDED="${MUGGLE_PR_WATCH_MAX_UNSEEDED:-180}"

# Seconds to sleep after `fails` consecutive failed fetches: the poll interval,
# then a linear back-off capped at 5 minutes so a sustained outage is retried
# calmly rather than hammered every 60s.
watcher_fetch_backoff() {
    local fails="$1" base="${MUGGLE_PR_WATCH_POLL_INTERVAL}" step secs
    step=$((fails * 30))
    secs=$((base + step))
    [ "$secs" -gt 300 ] && secs=300
    echo "$secs"
}

# Longest a loop sleeps on one spent rate limit before looking again. GitHub's
# primary quotas reset hourly, so a reset further out is a misread clock.
MUGGLE_PR_WATCH_MAX_BLIND_WAIT="${MUGGLE_PR_WATCH_MAX_BLIND_WAIT:-3600}"
# The wait on a secondary rate limit, which spends no quota and so names no
# reset. GitHub asks for at least a minute before retrying one.
MUGGLE_PR_WATCH_SECONDARY_LIMIT_WAIT="${MUGGLE_PR_WATCH_SECONDARY_LIMIT_WAIT:-120}"

# Seconds to sleep on a spent rate limit at `now`: until a second past `reset`
# (epoch seconds), or the secondary-limit wait when no reset is known. At least
# 1, at most MUGGLE_PR_WATCH_MAX_BLIND_WAIT.
watcher_rate_limit_wait() {
    local now="$1" reset="$2" secs
    if [ -n "$reset" ] && [ "$reset" -eq "$reset" ] 2>/dev/null; then
        secs=$((reset - now + 1))
    else
        secs="$MUGGLE_PR_WATCH_SECONDARY_LIMIT_WAIT"
    fi
    [ "$secs" -lt 1 ] && secs=1
    [ "$secs" -gt "$MUGGLE_PR_WATCH_MAX_BLIND_WAIT" ] && secs="$MUGGLE_PR_WATCH_MAX_BLIND_WAIT"
    echo "$secs"
}

# True when watch.pid exists and names a PID other than this loop's — a newer arm
# has taken ownership of the slot. Absent/empty watch.pid is not superseded: a
# loop that has not yet claimed the slot keeps running.
watcher_superseded() {
    local slot="$1" mypid="$2" owner
    [ -f "${slot}/watch.pid" ] || return 1
    owner=$(cat "${slot}/watch.pid" 2>/dev/null)
    [ -n "$owner" ] && [ "$owner" != "$mypid" ]
}

# Prints what a merged PR's watch does about its build decisions — none,
# polling, settle or expired — read from <slot>/last_seen.json by the verdict
# script, the one place it is decided. A slot that never recorded a
# build_decision_watch prints none without starting node, so every other merged
# PR ends exactly as before; a failed read prints none too, ending the watch
# rather than holding a merged slot open on a guess.
watcher_post_merge_watch_state() {
    local slot="$1" pr_key="$2" verdict_script="$3" last_seen_file="${1}/last_seen.json" verdict_line state="none"
    if [ -f "$last_seen_file" ] && grep -q '"build_decision_watch"' "$last_seen_file" 2>/dev/null; then
        while IFS= read -r verdict_line; do
            verdict_line="${verdict_line%$'\r'}"
            case "$verdict_line" in
                POST_MERGE_WATCH=*) state="${verdict_line#POST_MERGE_WATCH=}" ;;
            esac
        done < <(node "$verdict_script" post-merge-watch --pr-key "$pr_key" < "$last_seen_file" 2>/dev/null)
    fi
    printf '%s' "${state:-none}"
}

# The suffix a TERMINAL line carries for a merged PR's build-decision watch
# state: nothing when none was watched, so that line reads as it always has.
watcher_post_merge_watch_suffix() {
    [ "$1" = "none" ] || printf ' build-decision-watch=%s' "$1"
}

watcher_lifetime_exceeded() {
    local started="$1" now="$2" max="${3:-$MUGGLE_PR_WATCH_MAX_LIFETIME}"
    # 0 is unbounded, not "already expired" — the arithmetic below would other-
    # wise make every loop exit on its first iteration.
    [ "$max" -eq 0 ] 2>/dev/null && return 1
    [ $((now - started)) -ge "$max" ]
}

# True once a loop started at `started` has run for its monitor window.
watcher_window_elapsed() {
    local started="$1" now="$2" window="${3:-$MUGGLE_PR_WATCH_MONITOR_WINDOW}"
    [ "$window" -eq 0 ] 2>/dev/null && return 1
    [ $((now - started)) -ge "$window" ]
}

# Seconds to sleep: `desired`, cut short so the loop wakes at the end of its
# window rather than sleeping past its monitor — a 5-minute fetch backoff taken
# near the end would otherwise outlast the pipe. Never below 1.
watcher_window_sleep() {
    local started="$1" now="$2" desired="$3" window="${4:-$MUGGLE_PR_WATCH_MONITOR_WINDOW}" remaining
    if [ "$window" -eq 0 ] 2>/dev/null; then
        echo "$desired"
        return
    fi
    remaining=$((started + window - now))
    [ "$remaining" -lt 1 ] && remaining=1
    if [ "$desired" -lt "$remaining" ]; then echo "$desired"; else echo "$remaining"; fi
}

# True when the slot has gone unseeded longer than the cap allows. 0 is
# unbounded, matching `watcher_lifetime_exceeded`, for a caller that seeds the
# watermark out of band.
watcher_unseeded_too_long() {
    local waited="$1" max="${2:-$MUGGLE_PR_WATCH_MAX_UNSEEDED}"
    [ "$max" -eq 0 ] 2>/dev/null && return 1
    [ "$waited" -ge "$max" ]
}

# True when pid names a running process. `kill -0` sends no signal; EPERM means
# the process exists but is foreign, which still counts as alive. Used by
# arm-watcher's pre-arm dedup to decide whether a watcher already owns the slot.
watcher_pid_alive() {
    local pid="$1"
    [ -n "$pid" ] || return 1
    kill -0 "$pid" 2>/dev/null
}

# True when the slot's lease is held by a live loop that no longer belongs to the
# session arming now — the deaf-orphan case.
#
# A live PID proves the loop is running; it never proves anything is listening.
# On Windows a detached loop outlives the session that launched it, keeps
# polling, and keeps touching its heartbeat, while its stdout is the dead
# session's monitor pipe. Every liveness signal reads healthy and the events
# reach nobody. Because arming skipped on a live PID alone, that corpse blocked
# a live session from arming the PR for the whole lifetime cap — seven days
# since the default moved off six hours.
#
# Deliberately narrow. It answers only "is this lease held on behalf of some
# other session", which is decidable from state already on disk. It says nothing
# about a loop orphaned by its own session's monitor dying, where the owner still
# matches; that one needs a signal from the reader, which no file here carries.
#
# Conservative on every unknown — no watch.pid, a dead PID, no owner.json, or no
# current session id all answer false, so a slot is never reclaimed on a guess.
watcher_lease_is_foreign() {
    local slot="$1" current_session="$2" owner_pid owner_session
    [ -n "$current_session" ] || return 1
    [ -f "${slot}/watch.pid" ] || return 1
    owner_pid=$(tr -d ' \r\n' < "${slot}/watch.pid" 2>/dev/null)
    watcher_pid_alive "$owner_pid" || return 1
    [ -f "${slot}/owner.json" ] || return 1
    owner_session=$(sed -n 's/.*"session_id"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "${slot}/owner.json" | head -1)
    [ -n "$owner_session" ] || return 1
    [ "$owner_session" != "$current_session" ]
}
