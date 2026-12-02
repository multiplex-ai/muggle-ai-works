#!/usr/bin/env bash

# Records the work a watch has seen due on its PR — review feedback nobody
# handled, a rebase or red CI — so the owning session's turn-end gate can tell
# an event it acted on from one it sat on. Sourced by pr-watch-arm.sh and
# pr-watch-loop.sh.
#
# The gate runs in a Stop hook with about a second to answer and no network, so
# it cannot ask the provider what is due; it reads this file and the slot's
# attempt counters instead. A session once held a stale branch and a red head
# for a day by re-arming its watch, whose drain floored both as "handled", and
# answering every wake with a question. Nothing on disk said the work was due,
# so nothing could notice. This file is that record.
#
# Rewritten whole each time what is due changes; left empty when nothing is, so
# the gate's shell pre-filter reads an empty file as nothing owed.

MUGGLE_PR_WATCH_DUE_FILE="watch-due.env"

# Writes <slot>/watch-due.env: the head the observation was made on, the
# `<head>..<base-tip>` key of a rebase found due (empty when the branch is
# current), the head whose checks settled red (empty otherwise), and — only
# when the arm found feedback unhandled — the arm read's feedback lists in the
# state projection's spelling: body-only review ids, conversation comment ids,
# and unanswered threads as `<comment>:<review>`. A loop reporting that
# feedback does not handle it, so the gate judges the lists against
# last_seen.json rather than against what was reported. Then two records that
# owe nothing: the head a held PR moved to (HELD_HEAD_MOVED), and the epoch
# window a spent rate limit left the loop blind (BLIND_SINCE, BLIND_UNTIL).
# Builtins only, since the loop writes it every time what is due changes.
watch_record_due_work() {
    local slot="$1" head_sha="$2" rebase_due_key="$3" ci_red_head="$4"
    local feedback_reviews="${5-}" feedback_conversation="${6-}" feedback_threads="${7-}"
    local held_head_moved="${8-}" blind_since="${9-}" blind_until="${10-}"
    local due_file="${slot}/${MUGGLE_PR_WATCH_DUE_FILE}"
    if [ -z "$rebase_due_key" ] && [ -z "$ci_red_head" ] && [ -z "$feedback_reviews" ] \
        && [ -z "$feedback_conversation" ] && [ -z "$feedback_threads" ] \
        && [ -z "$held_head_moved" ] && [ -z "$blind_since" ]; then
        : > "$due_file"
        return 0
    fi
    printf 'HEAD="%s"\nREBASE_DUE="%s"\nCI_RED_HEAD="%s"\nFEEDBACK_REVIEWS="%s"\nFEEDBACK_CONVERSATION="%s"\nFEEDBACK_THREADS="%s"\n' \
        "$head_sha" "$rebase_due_key" "$ci_red_head" "$feedback_reviews" "$feedback_conversation" "$feedback_threads" \
        > "$due_file"
    [ -n "$held_head_moved" ] && printf 'HELD_HEAD_MOVED="%s"\n' "$held_head_moved" >> "$due_file"
    [ -n "$blind_since" ] && printf 'BLIND_SINCE="%s"\nBLIND_UNTIL="%s"\n' "$blind_since" "$blind_until" >> "$due_file"
    return 0
}
