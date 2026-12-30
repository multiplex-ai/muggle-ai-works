#!/usr/bin/env bash

# Wake conditions for the muggle-pr-followup watch loop — the single definition
# of what makes a quiet watcher speak. Sourced by pr-watch-loop.sh.
#
# These live in a file, rather than in the prose an arming session reads, because
# a re-derived loop silently loses conditions. Observed across four slots on one
# machine: two implemented the behind-base wake and two did not, and the two that
# did not left their PRs permanently unmergeable under a watcher that looked
# healthy — alive, heartbeating, no fetch errors, and nothing to say. A dropped
# wake has no failure mode that anyone notices.
#
# Every function is pure: arguments in, one event line on stdout, no I/O and no
# provider calls. That keeps each condition directly testable, which is the
# property prose never had. Exit 0 means "woke and emitted", 1 means "stay quiet".
# Each caller owns its own floor and advances it only on a real wake, so one
# occurrence fires exactly once.

# Splits the tab-separated state line into its fields, one per line, preserving
# empty ones. Not a wake, but every wake below reads its arguments out of this.
#
# `IFS=$'\t' read` cannot do it: tab is an IFS *whitespace* character, so bash
# collapses runs of tabs into a single delimiter, and the two adjacent tabs an
# empty field produces silently shift every later field left. With no unresolved
# thread — the common case, and also what a push leaves behind once its thread
# goes outdated — the thread field is empty, so the pending-check count lands in
# unresolved_threads and fires a thread wake for a PR with no threads, while the
# check digest lands in failed_checks and leaves red-CI detection reading a
# string where it expects a count. awk with an explicit FS does not collapse.
#
# A CRLF-terminated projection (jq on Windows) would leave a carriage return on
# the last field, which is numeric and would then fail every comparison.
watch_split_state() {
    printf '%s\n' "$1" | awk -F'\t' '{sub(/\r$/, ""); for (i = 1; i <= NF; i++) print $i}'
}

# Loads a state line's fields into the array STATE_FIELDS, empty fields kept.
# Read line by line rather than with `mapfile`, which bash 3.2 lacks — and 3.2
# is the system bash on macOS, where a missing builtin left every field empty
# and the watch unable to see a review, a red check, or a merge.
watch_read_state_fields() {
    local field
    STATE_FIELDS=()
    while IFS= read -r field; do
        STATE_FIELDS+=("$field")
    done < <(watch_split_state "$1")
}

# A submitted review newer than the floor. Monotonic ids, so `>` is the whole
# test. PENDING (unsubmitted) reviews are excluded by the caller's query — they
# are the reviewer's own drafts and are not feedback until submitted.
watch_wake_review() {
    local pr="$1" latest="$2" floor="$3"
    [ "${latest:-0}" -gt "${floor:-0}" ] 2>/dev/null || return 1
    echo "EVENT pr=$pr new submitted review id=$latest"
}

# A thread comment newer than the floor. Same monotonic-id reasoning as reviews.
watch_wake_comment() {
    local pr="$1" latest="$2" floor="$3"
    [ "${latest:-0}" -gt "${floor:-0}" ] 2>/dev/null || return 1
    echo "EVENT pr=$pr new thread comment id=$latest"
}

# A top-level PR comment (the Conversation tab) newer than the floor. The
# projection already dropped muggle's own posts and bot authors, so whatever is
# left is a human's. Issue-comment ids are monotonic like the two above, but a
# sequence of their own, hence a floor of their own.
watch_wake_conversation_comment() {
    local pr="$1" latest="$2" floor="$3"
    [ "${latest:-0}" -gt "${floor:-0}" ] 2>/dev/null || return 1
    echo "EVENT pr=$pr new conversation comment id=$latest"
}

# A thread that is unresolved and not already known to be. `known` is the
# semicolon-joined THREADS floor; membership is the test, not ordering, because
# thread ids are opaque strings rather than a monotonic sequence.
watch_wake_thread() {
    local pr="$1" thread_id="$2" known="$3"
    [ -n "$thread_id" ] || return 1
    case ";${known};" in
        *";${thread_id};"*) return 1 ;;
    esac
    echo "EVENT pr=$pr thread newly unresolved id=$thread_id"
}

# True when the head's checks have **settled** red: nothing still pending and at
# least one failure. Pending-with-a-failure is not red yet — a run in flight may
# still go green, and the tick would idle on it anyway.
watch_checks_settled_red() {
    local pending_count="$1" failed_count="$2"
    [ "${pending_count:-0}" -eq 0 ] 2>/dev/null || return 1
    [ "${failed_count:-0}" -gt 0 ] 2>/dev/null
}

# The identity of one red verdict: the head plus the run ids of its failed
# checks (the state line's red-check-runs).
watch_ci_red_key() {
    printf '%s@%s' "$1" "$2"
}

# The head's checks having settled red (watch_checks_settled_red).
#
# The floor is a red key (watch_ci_red_key) rather than a monotonic id because a
# check rollup is not monotonic: it flips green to red and resets on every push.
# The head alone is not enough: a fix-ci cycle that settles the walkthrough or
# reruns a check keeps the head, and when that new run comes back red too it is
# news the cycle is waiting on. A head-only floor swallowed it, so the re-run's
# verdict never reached anyone.
watch_wake_ci_red() {
    local pr="$1" pending_count="$2" failed_count="$3" head_sha="$4" red_key="$5" floor="$6"
    [ -n "$head_sha" ] || return 1
    [ "$red_key" != "$floor" ] || return 1
    watch_checks_settled_red "$pending_count" "$failed_count" || return 1
    echo "EVENT pr=$pr checks settled red head=$head_sha"
}

# True when the branch needs a rebase onto its base: conflicting with it, or
# behind it by a measured, positive count. An unreadable count is not behind.
watch_branch_needs_rebase() {
    local mergeable="$1" behind_count="$2"
    [ "$mergeable" = "CONFLICTING" ] && return 0
    [ -n "$behind_count" ] && [ "$behind_count" -gt 0 ] 2>/dev/null
}

# The branch needing a rebase onto its base — conflicting with it, or merely
# behind it.
#
# Behind is the half that regenerated loops kept dropping, and it is invisible
# from the signals a conflict check uses: a behind-but-clean branch reports
# mergeable=MERGEABLE, exactly like a current one. `mergeStateStatus` cannot
# stand in either — it is one enum with precedence, and BLOCKED (review
# required) masks BEHIND on any PR still awaiting approval, which is most of
# them. Behind-ness has to be measured, so the caller passes `behind_count` from
# a compare call.
#
# The floor is the rebase key `<head_sha>..<base_tip_sha>`, pairing both sides:
# staleness is a function of the pair, so a head-only key would wedge
# permanently the first time the base advanced (nothing can move the head while
# the branch sits blocked). Pairing re-arms whenever either side moves.
watch_wake_rebase() {
    local pr="$1" mergeable="$2" behind_count="$3" rebase_key="$4" floor="$5"
    [ -n "$rebase_key" ] || return 1
    [ "$rebase_key" != "$floor" ] || return 1
    watch_branch_needs_rebase "$mergeable" "$behind_count" || return 1
    if [ "$mergeable" = "CONFLICTING" ]; then
        echo "EVENT pr=$pr branch conflicting with base key=$rebase_key"
        return 0
    fi
    echo "EVENT pr=$pr branch behind base by $behind_count — rebase due key=$rebase_key"
}

# A blocked watch whose CI signature moved at all. This is a resume probe, not a
# failure probe: it is dormant unless `blocked_digest` is set, and it wakes on
# any move away from that value rather than only on red, so a block waiting on a
# green pass, a rerun, or an external deploy check resumes as promptly as one
# waiting on a failure.
watch_wake_blocked_resume() {
    local pr="$1" digest="$2" blocked_digest="$3"
    [ -n "$blocked_digest" ] || return 1
    [ -n "$digest" ] || return 1
    [ "$digest" != "$blocked_digest" ] || return 1
    echo "EVENT pr=$pr ci digest moved while blocked — resume check"
}

# A red head's repair wait on a temporary blocker — an outage or usage limit —
# running out. Nothing on the PR moves when a provider recovers, so without this
# the block holds until someone pushes. It fires once per retry time: the next
# wait a failed retry records carries a later one.
watch_wake_ci_retry_due() {
    local pr="$1" now="$2" retry_at="$3" floor="$4"
    [ -n "$retry_at" ] || return 1
    [ "$retry_at" != "$floor" ] || return 1
    [ "$now" -ge "$retry_at" ] 2>/dev/null || return 1
    echo "EVENT pr=$pr repair wait elapsed — retry the E2E repair"
}

# Prints the answer to decision `decision_id`, posted as comment `comment_id`,
# from the state line's decision-ticks, decision-replies and
# decision-id-replies; returns 1 when it has none. `watched` is the watermark's
# DECISIONS (`<id>:<comment-id>,...`). A spec-document decision has no comment,
# so it passes 0 and empty ticks and replies: only a reply naming it answers it
# here, and watch_doc_decision_choice reads its ticked box.
#
# A bare `/muggle` reply names no decision, so it answers the newest watched
# decision posted before it: one posted after another decision is that one's.
# A reply naming the decision answers it whenever it was posted after it.
# Between a tick and a reply the newer wins.
watch_decision_choice() {
    local decision_id="$1" comment_id="$2" ticks="$3" replies="$4" watched="$5" id_replies="${6-}"
    local choice="" chosen_at=-1 entry entry_key entry_choice entry_at entry_comment rest watched_entry other_comment is_newer_decision
    local -a entries watched_entries
    IFS=',' read -ra entries <<< "$ticks"
    # Bash 3.2 (macOS) reads an empty array as unbound under `set -u`.
    for entry in ${entries[@]+"${entries[@]}"}; do
        entry_key="${entry%%:*}"; rest="${entry#*:}"; entry_choice="${rest%%:*}"; entry_at="${rest#*:}"
        [ "$entry_key" = "$decision_id" ] || continue
        choice="$entry_choice"
        chosen_at="$entry_at"
    done
    IFS=',' read -ra watched_entries <<< "$watched"
    IFS=',' read -ra entries <<< "$replies"
    for entry in ${entries[@]+"${entries[@]}"}; do
        entry_key="${entry%%:*}"; rest="${entry#*:}"; entry_choice="${rest%%:*}"; entry_at="${rest#*:}"
        [ "$entry_key" -gt "$comment_id" ] 2>/dev/null || continue
        is_newer_decision=""
        for watched_entry in ${watched_entries[@]+"${watched_entries[@]}"}; do
            other_comment="${watched_entry#*:}"
            [ "$other_comment" -gt "$comment_id" ] 2>/dev/null && [ "$other_comment" -lt "$entry_key" ] 2>/dev/null \
                && is_newer_decision=1
        done
        [ -z "$is_newer_decision" ] || continue
        [ "$entry_at" -ge "$chosen_at" ] 2>/dev/null || continue
        choice="$entry_choice"
        chosen_at="$entry_at"
    done
    IFS=',' read -ra entries <<< "$id_replies"
    for entry in ${entries[@]+"${entries[@]}"}; do
        entry_key="${entry%%:*}"; rest="${entry#*:}"; entry_choice="${rest%%:*}"; rest="${rest#*:}"
        entry_at="${rest%%:*}"; entry_comment="${rest#*:}"
        [ "$entry_key" = "$decision_id" ] || continue
        [ "$entry_comment" -gt "$comment_id" ] 2>/dev/null || continue
        [ "$entry_at" -ge "$chosen_at" ] 2>/dev/null || continue
        choice="$entry_choice"
        chosen_at="$entry_at"
    done
    [ -n "$choice" ] || return 1
    printf '%s' "$choice"
}

# Prints the option ticked in decision `decision_id`'s block of a spec
# document's text; returns 1 unless the block is there, closed by its end
# marker, with exactly one box ticked. The grammar is the PR comment's:
# src/pr-decision/decisionDocument.ts finds the block and decisionComment.ts
# reads its ticks, and this mirrors both, so the loop and `muggle decision
# read` agree on what counts as an answer. The id is compared as text: a `.` in
# it is not a pattern.
watch_doc_decision_choice() {
    local document_text="$1" decision_id="$2" choice
    choice="$(printf '%s\n' "$document_text" | awk -v start_prefix="<!-- muggle-decision:v1 id=${decision_id} slot=" \
        -v end_marker="<!-- /muggle-decision id=${decision_id} -->" '
        {
            sub(/\r$/, "")
            line = $0
            sub(/^[ \t]+/, "", line)
            sub(/[ \t]+$/, "", line)
        }
        !is_in_block {
            if (index(line, start_prefix) == 1 && substr(line, length(start_prefix) + 1) ~ /^[^ \t]+ -->$/) is_in_block = 1
            next
        }
        line == end_marker { is_closed = 1; exit }
        {
            option_line = $0
            gsub(/^[ \t\f\v]+|[ \t\f\v]+$/, "", option_line)
            if (option_line ~ /^- \[[xX]\] [0-9]+\. /) {
                ticked_count++
                ticked_option = substr(option_line, 7)
                sub(/\..*$/, "", ticked_option)
            }
        }
        END { if (is_closed && ticked_count == 1) print ticked_option }
    ')"
    [ -n "$choice" ] || return 1
    printf '%s' "$choice"
}

# A watched Slack decision that `muggle decision read`'s `read_lines` print
# answered or defaulted, unless `reported` (comma-joined decision ids) already
# names it: either way it is settled and is read no more. The id is compared as
# text: a `.` in it is not a pattern.
watch_wake_im_decision_settled() {
    local pr="$1" decision_id="$2" read_lines="$3" reported="$4" read_line
    [ -n "$decision_id" ] || return 1
    case ",${reported}," in
        *",${decision_id},"*) return 1 ;;
    esac
    while IFS= read -r read_line; do
        case "${read_line%$'\r'}" in
            "DECISION id=${decision_id} state=answered "*)
                echo "EVENT pr=$pr im decision answered id=$decision_id"
                return 0
                ;;
            "DECISION id=${decision_id} state=defaulted "*)
                echo "EVENT pr=$pr im decision defaulted id=$decision_id"
                return 0
                ;;
        esac
    done <<< "$read_lines"
    return 1
}

# A watched decision answered, unless `reported` (comma-joined decision ids)
# already names it: the tick records the answer, and the next arm stops
# watching it.
watch_wake_decision_answered() {
    local pr="$1" decision_id="$2" choice="$3" reported="$4"
    [ -n "$decision_id" ] && [ -n "$choice" ] || return 1
    case ",${reported}," in
        *",${decision_id},"*) return 1 ;;
    esac
    echo "EVENT pr=$pr decision answered id=$decision_id choice=$choice"
}
