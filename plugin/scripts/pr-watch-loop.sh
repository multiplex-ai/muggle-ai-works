#!/usr/bin/env bash

# The muggle-pr-followup watch loop. One process per PR slot: polls provider
# state silently, and exits as soon as a poll finds something — printing one line
# per new event — or the PR goes terminal.
#
# It runs as a background shell, which wakes the owning session only when the
# process exits. So a quiet PR costs the session nothing, and each report costs
# one turn, after which the session handles it and arms a fresh loop.
#
# Ships as a file so arming runs it rather than rewrites it. A loop re-derived
# from prose on every arm drifts — the behind-base wake went missing from half
# the slots on one machine that way, leaving PRs unmergeable under watchers that
# looked healthy. The wake conditions live in pr-watch-events.sh; this file is
# the I/O around them.
#
# A merged PR whose slot still watches a build decision is the one exception to
# terminal: the loop polls on for that decision's answer alone, until it is
# answered or the watch's expires_at passes.
#
# Usage: pr-watch-loop.sh --slot <dir> --repo <owner/name> --pr <n> --base <branch>

set -uo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

slot=""
repo=""
pr_number=""
base_branch="master"

while [ $# -gt 0 ]; do
    case "$1" in
        --slot) slot="$2"; shift 2 ;;
        --repo) repo="$2"; shift 2 ;;
        --pr) pr_number="$2"; shift 2 ;;
        --base) base_branch="$2"; shift 2 ;;
        *) echo "pr-watch-loop: unknown argument $1" >&2; exit 2 ;;
    esac
done

if [ -z "$slot" ] || [ -z "$repo" ] || [ -z "$pr_number" ]; then
    echo "pr-watch-loop: --slot, --repo and --pr are required" >&2
    exit 2
fi

# Resolved absolutely at arm time so they still load after the arming session is
# gone. Guards missing means the plugin moved or upgraded underneath this loop —
# a newer version's watcher owns the slot now, so step down rather than run on
# without the supersede check.
for lib in pr-watch-guards.sh pr-watch-events.sh pr-watch-fetch.sh pr-watch-due.sh pr-watch-floors.sh pr-watch-qos.sh; do
    [ -f "${script_dir}/${lib}" ] || exit 0
    # shellcheck source=/dev/null
    . "${script_dir}/${lib}"
done

# Same reasoning as the guards: a missing projection means the plugin moved or
# upgraded underneath this loop, so step down rather than poll with no state to
# compare against.
[ -f "${script_dir}/pr-watch-state.jq" ] || exit 0
state_projection="$(cat "${script_dir}/pr-watch-state.jq")"

echo "$$" > "${slot}/watch.pid"
# Who hears this loop's exit. A session hears the background command it armed;
# a loop the muggle watch service started is heard by the service, which wakes
# the owner session only when the loop reports. A session arming the slot takes
# it back, and its own drain covers whatever an undelivered service report held,
# the ones queued while a service loop watched on included.
if [ -n "${MUGGLE_PR_WATCH_LISTENER:-}" ]; then
    printf '%s\n' "$MUGGLE_PR_WATCH_LISTENER" > "${slot}/watch-listener"
else
    rm -f "${slot}/watch-listener" "${slot}/watch-service.out" "${slot}/watch-service.queued.out"
fi
started=$(date +%s)
fails=0
unseeded=0
# Set once the first iteration has run. Until then the window cannot roll the
# loop over, so a start-up slow enough to spend the whole window still gets one
# look at the PR rather than handing back a watch that never polled.
has_iterated=""

# What watch-due.env last recorded, so the file is rewritten only when the due
# work changes rather than every poll.
recorded_due_work="unrecorded"
# The feedback the arm recorded due. The loop has no last_seen.json to judge it
# against, and reporting it does not handle it, so every rewrite carries it on
# until the next arm reads it handled.
due_feedback_reviews="$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_DUE_FILE" FEEDBACK_REVIEWS)"
due_feedback_conversation="$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_DUE_FILE" FEEDBACK_CONVERSATION)"
due_feedback_threads="$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_DUE_FILE" FEEDBACK_THREADS)"
# A head move under a held PR and a rate-limit blind window outlive the loop
# that saw them, so a fresh loop carries both on from the record.
held_head_moved="$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_DUE_FILE" HELD_HEAD_MOVED)"
blind_since="$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_DUE_FILE" BLIND_SINCE)"
blind_until="$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_DUE_FILE" BLIND_UNTIL)"
# The head the hold was armed over, from the arm's record; else the first poll's.
held_baseline_head="$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_DUE_FILE" HEAD)"
due_head="$held_baseline_head"
due_ci_red_head="$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_DUE_FILE" CI_RED_HEAD)"
due_rebase_key="$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_DUE_FILE" REBASE_DUE)"

# Pin the token once: a detached loop can lose access to gh's OS keyring
# mid-run, which surfaces as empty fetches rather than an error.
pinned_token="$(gh auth token 2>/dev/null)"
[ -n "$pinned_token" ] && export GH_TOKEN="$pinned_token"


# What earlier loops already reported. Without these, work the session saw and
# chose not to act on — a HOLD WATCH, a comment needing no reply — would end
# every fresh loop on its first poll. A blocked-resume floor holds only for the
# block it was reported under (BLOCKED_FOR), so the same digest can resume a
# later block.
read_reported() {
    watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_REPORTED_FILE" "$1"
}
reported_review=$(read_reported REV)
reported_comment=$(read_reported COM)
reported_conversation=$(read_reported CONV)
reported_threads=$(read_reported THREADS)
floor_ci_red=$(read_reported CIRED)
floor_rebase=$(read_reported REBASED)
floor_blocked_digest=$(read_reported BLOCKED_CIDIGEST)
floor_blocked_for=$(read_reported BLOCKED_FOR)
floor_ci_retry_at=$(read_reported CI_RETRY_AT)
reported_decisions=$(read_reported DECISIONS_ANSWERED)

read_watermark() {
    watch_read_slot_value "$slot" watch-watermark.env "$1"
}

verdict_script="${script_dir}/pr-watch-verdict.mjs"
last_seen_file="${slot}/last_seen.json"

# Linear caps each API key's requests per hour, so its threads are read every
# fifth poll: about every five minutes at the default interval, the first poll
# included.
TICKET_POLL_EVERY_ITERATIONS=5
ticket_poll_iteration=0

# Whether the forward stages still own the PR, read from last_seen.json on every
# poll. The handoff lifts the hold by rewriting that file while this loop runs,
# so a hold copied in at arm time kept a released PR silent through conflicts
# and red CI for the rest of the loop's life. Lifting removes the key, so a file
# without it is not held and starts no node. A missing file or a failed read is
# not held either: a wake the tick defers costs a turn, a silence costs the PR.
forward_stages_in_flight() {
    [ -f "$last_seen_file" ] && grep -q '"forward_stages_in_flight"' "$last_seen_file" 2>/dev/null || return 1
    [ "$(node "$verdict_script" forward-hold --pr-key "${repo}#${pr_number}" < "$last_seen_file" 2>/dev/null)" = "FORWARD_HOLD=1" ]
}

higher_id() {
    if [ "${1:-0}" -gt "${2:-0}" ] 2>/dev/null; then printf '%s' "${1:-0}"; else printf '%s' "${2:-0}"; fi
}

# Every wait goes through here so that none, however long, can carry the loop
# past the end of its monitor window.
pause() {
    sleep "$(watcher_window_sleep "$started" "$(date +%s)" "$1")"
}

record_due() {
    watch_record_due_work "$slot" "$due_head" "$due_rebase_key" "$due_ci_red_head" \
        "$due_feedback_reviews" "$due_feedback_conversation" "$due_feedback_threads" \
        "$held_head_moved" "$blind_since" "$blind_until"
}

while :; do
    watcher_superseded "$slot" "$$" && exit 0
    if watcher_lifetime_exceeded "$started" "$(date +%s)"; then
        echo "EXPIRED pr=$pr_number watch lifetime of ${MUGGLE_PR_WATCH_MAX_LIFETIME}s reached — re-arm to keep watching"
        exit 0
    fi
    # Exit while the Monitor that owns this stdout is still reading, and say so:
    # the line is the owning session's cue to re-arm, and ending here is what
    # frees the lease that re-arm needs. A loop that ran on past its monitor would
    # keep that lease and heartbeat fresh while reporting to no one.
    if [ -n "$has_iterated" ] && watcher_window_elapsed "$started" "$(date +%s)"; then
        echo "ROLLOVER pr=$pr_number monitor window of ${MUGGLE_PR_WATCH_MONITOR_WINDOW}s elapsed — re-arm to keep watching"
        exit 0
    fi
    has_iterated=1
    touch "${slot}/watch-heartbeat" 2>/dev/null

    # No watermark yet means the arming session has not finished seeding. Wait
    # rather than treat every floor as zero, which would fire the whole backlog —
    # but not forever. Every wake condition below is evaluated against a floor
    # read from this file, so a loop that never gets one polls nothing, reports
    # nothing and never reaches the terminal check, while still holding its PID
    # lease and touching its heartbeat. That combination is the worst kind of
    # broken: reconcile reads the live lease and fresh beacon as healthy and
    # declines to re-arm, so the PR is silently unwatched for as long as the
    # session lives. Fail loudly instead.
    if [ ! -f "${slot}/watch-watermark.env" ]; then
        unseeded=$((unseeded + MUGGLE_PR_WATCH_POLL_INTERVAL))
        if watcher_unseeded_too_long "$unseeded"; then
            echo "WATCH-FAIL pr=$pr_number no watch-watermark.env after ${unseeded}s — arming never seeded it, so this watch can detect nothing (arm-watcher.md steps 1-2)"
            watch_qos_record watcher-down "$repo" "$pr_number" "" "$$-$started"
            exit 1
        fi
        pause "$MUGGLE_PR_WATCH_POLL_INTERVAL"
        continue
    fi
    unseeded=0

    watermark_review=$(read_watermark REV)
    watermark_comment=$(read_watermark COM)
    watermark_conversation=$(read_watermark CONV)
    watermark_threads=$(read_watermark THREADS)
    watermark_ci_red=$(read_watermark CIRED)
    watermark_rebase=$(read_watermark REBASED)
    watermark_blocked_digest=$(read_watermark BLOCKED_CIDIGEST)
    watermark_rebase_held=$(read_watermark REBASE_HELD)
    watermark_ci_retry_at=$(read_watermark CI_RETRY_AT)
    watermark_decisions=$(read_watermark DECISIONS)
    watermark_doc_decisions=$(read_watermark DOC_DECISIONS)
    watermark_ticket_decisions=$(read_watermark TICKET_DECISIONS)
    is_forward_held=""
    forward_stages_in_flight && is_forward_held=1

    state_line=$(watch_fetch_state "$repo" "$pr_number" "$slot" "$state_projection")

    # A spent rate limit fails every poll until its reset, so polling on only
    # burns the quota that is meant to recover. Sleep to the reset instead, and
    # leave every floor where it was: the first good poll reports whatever landed
    # while the loop was blind. An outage that ends on its own is not a failure.
    if [ -z "$state_line" ] && watch_fetch_was_rate_limited "$slot"; then
        now=$(date +%s)
        blind_wait=$(watcher_rate_limit_wait "$now" "$(watch_fetch_rate_limit_reset "$slot")")
        blind_since="${blind_since:-$now}"
        blind_until=$((now + blind_wait))
        record_due
        recorded_due_work="unrecorded"
        pause "$blind_wait"
        continue
    fi

    # One quick retry before counting a strike: a single flaky call should not
    # advance the failure budget.
    [ -z "$state_line" ] && { sleep 3; state_line=$(watch_fetch_state "$repo" "$pr_number" "$slot" "$state_projection"); }

    if [ -z "$state_line" ]; then
        fails=$((fails + 1))
        echo "$(date -u +%FT%TZ) fetch empty (${fails}/${MUGGLE_PR_WATCH_MAX_FETCH_FAILURES})" >> "${slot}/watch-fetch.log"
        if [ "$fails" -ge "$MUGGLE_PR_WATCH_MAX_FETCH_FAILURES" ]; then
            echo "WATCH-FAIL pr=$pr_number ${fails} consecutive fetch failures — see watch-fetch.log"
            watch_qos_record watcher-down "$repo" "$pr_number" "" "$$-$started"
            exit 1
        fi
        pause "$(watcher_fetch_backoff "$fails")"
        continue
    fi

    watch_read_state_fields "$state_line"
    pr_state="${STATE_FIELDS[0]-}"
    head_sha="${STATE_FIELDS[1]-}"
    base_tip_sha="${STATE_FIELDS[2]-}"
    mergeable="${STATE_FIELDS[3]-}"
    latest_review="${STATE_FIELDS[4]-}"
    latest_comment="${STATE_FIELDS[5]-}"
    unresolved_threads="${STATE_FIELDS[6]-}"
    pending_checks="${STATE_FIELDS[7]-}"
    failed_checks="${STATE_FIELDS[8]-}"
    ci_digest="${STATE_FIELDS[9]-}"
    ci_red_key="$(watch_ci_red_key "$head_sha" "${STATE_FIELDS[10]-}")"
    latest_conversation="${STATE_FIELDS[11]-}"
    decision_ticks="${STATE_FIELDS[15]-}"
    decision_replies="${STATE_FIELDS[16]-}"
    decision_id_replies="${STATE_FIELDS[17]-}"

    is_post_merge_watch=""
    if [ "$pr_state" = "MERGED" ] || [ "$pr_state" = "CLOSED" ]; then
        post_merge_watch="none"
        [ "$pr_state" = "MERGED" ] \
            && post_merge_watch="$(watcher_post_merge_watch_state "$slot" "${repo}#${pr_number}" "$verdict_script")"
        if [ "$post_merge_watch" != "polling" ]; then
            echo "TERMINAL pr=$pr_number state=$pr_state$(watcher_post_merge_watch_suffix "$post_merge_watch")"
            exit 0
        fi
        is_post_merge_watch=1
    fi

    if [ "$pr_state" != "OPEN" ] && [ -z "$is_post_merge_watch" ]; then
        fails=$((fails + 1))
        if [ "$fails" -ge "$MUGGLE_PR_WATCH_MAX_FETCH_FAILURES" ]; then
            echo "WATCH-FAIL pr=$pr_number unreadable state after ${fails} tries"
            watch_qos_record watcher-down "$repo" "$pr_number" "" "$$-$started"
            exit 1
        fi
        pause "$(watcher_fetch_backoff "$fails")"
        continue
    fi
    fails=0
    has_reported=""

    if [ -n "$blind_since" ]; then
        watch_log_blind_window "$slot" "$pr_number" "$blind_since" "$(date +%s)"
        blind_since=""
        blind_until=""
    fi

    # A merged PR has no review, CI or branch left to act on: only its build
    # decision's answer wakes the watch.
    if [ -z "$is_post_merge_watch" ]; then
        # A head move under a held PR is the cycle's own push or a base merged in
        # from outside it. Either way Stage 6 and 7 test the live head, so the move
        # is recorded for them and wakes nobody.
        if [ -n "$is_forward_held" ]; then
            held_baseline_head="${held_baseline_head:-$head_sha}"
            [ "$head_sha" != "$held_baseline_head" ] && held_head_moved="$head_sha"
        fi

        watch_wake_review "$pr_number" "$latest_review" "$(higher_id "$watermark_review" "$reported_review")" && has_reported=1
        watch_wake_comment "$pr_number" "$latest_comment" "$(higher_id "$watermark_comment" "$reported_comment")" && has_reported=1

        # A watermark armed before conversation comments were watched has no CONV
        # floor, and reading that as zero would report every human comment the PR
        # ever had. Such a slot floors at this loop's first read until a re-arm
        # seeds the key from its drain.
        if ! watch_slot_has_key "$slot" watch-watermark.env CONV; then
            legacy_conversation_floor="${legacy_conversation_floor:-${latest_conversation:-0}}"
            watermark_conversation="$legacy_conversation_floor"
        fi
        watch_wake_conversation_comment "$pr_number" "$latest_conversation" \
            "$(higher_id "$watermark_conversation" "$reported_conversation")" && has_reported=1

        if [ -n "$unresolved_threads" ]; then
            IFS=';' read -ra thread_ids <<< "$unresolved_threads"
            for thread_id in "${thread_ids[@]}"; do
                watch_wake_thread "$pr_number" "$thread_id" "${watermark_threads};${reported_threads}" && has_reported=1
            done
        fi

        # Either floor quiets the red verdict: the watermark's when fix-ci settled
        # it, the reported one when a loop already told the session about it.
        # A held PR's red is the walkthrough Stage 6 is about to run, and the tick
        # defers every cycle until the Stage 8 handoff lifts the hold, so no CI wake
        # fires. The first poll after it lifts judges the PR as it stands then.
        ci_red_floor="$watermark_ci_red"
        [ "$floor_ci_red" = "$ci_red_key" ] && ci_red_floor="$floor_ci_red"
        if [ -z "$is_forward_held" ] \
            && watch_wake_ci_red "$pr_number" "$pending_checks" "$failed_checks" "$head_sha" "$ci_red_key" "$ci_red_floor"; then
            floor_ci_red="$ci_red_key"
            has_reported=1
        fi

        rebase_key="${head_sha}..${base_tip_sha}"
        if [ "$watermark_rebase_held" = "1" ] || [ -n "$is_forward_held" ]; then
            # The PR spent its catch-up rebase budget, or its forward stages still own
            # it: either way the tick refuses the rebase a wake would ask for, so
            # nothing is due either.
            due_rebase_key=""
        elif [ "$rebase_key" = "$watermark_rebase" ] || [ "$rebase_key" = "$floor_rebase" ]; then
            # Only a key already found due is ever floored, and the pair's standing
            # cannot change until the head or the base moves, which mints a new key.
            due_rebase_key="$rebase_key"
        else
            behind_count=$(watch_fetch_behind_count "$repo" "$base_branch" "$head_sha" "$slot")
            due_rebase_key=""
            if watch_wake_rebase "$pr_number" "$mergeable" "$behind_count" "$rebase_key" ""; then
                floor_rebase="$rebase_key"
                due_rebase_key="$rebase_key"
                has_reported=1
            fi
        fi

        ci_red_head=""
        watch_checks_settled_red "$pending_checks" "$failed_checks" && ci_red_head="$head_sha"
        due_head="$head_sha"
        due_ci_red_head="$ci_red_head"
        due_work="${head_sha} ${due_rebase_key} ${ci_red_head} ${held_head_moved}"
        if [ "$due_work" != "$recorded_due_work" ]; then
            record_due
            recorded_due_work="$due_work"
            [ -n "$ci_red_head" ] && watch_qos_record ci-red-observed "$repo" "$pr_number" "$ci_red_head"
        fi

        # The tick owns clearing the block, and it may not run for a while. Holding
        # the reported digest stops each fresh loop repeating it in the meantime — the
        # repeat nagging the design rules out — while a further move still wakes it.
        [ "$floor_blocked_for" = "$watermark_blocked_digest" ] || floor_blocked_digest=""
        if [ -z "$is_forward_held" ] && [ "$ci_digest" != "$floor_blocked_digest" ] \
            && watch_wake_blocked_resume "$pr_number" "$ci_digest" "$watermark_blocked_digest"; then
            floor_blocked_digest="$ci_digest"
            floor_blocked_for="$watermark_blocked_digest"
            has_reported=1
        fi

        if [ -z "$is_forward_held" ] && watch_wake_ci_retry_due "$pr_number" "$(date +%s)" "$watermark_ci_retry_at" "$floor_ci_retry_at"; then
            floor_ci_retry_at="$watermark_ci_retry_at"
            has_reported=1
        fi
    fi

    # An answered decision unblocks the work it holds, so it wakes held or not.
    if [ -n "$watermark_decisions" ]; then
        IFS=',' read -ra watched_decisions <<< "$watermark_decisions"
        for watched_decision in ${watched_decisions[@]+"${watched_decisions[@]}"}; do
            decision_id="${watched_decision%%:*}"
            decision_choice="$(watch_decision_choice "$decision_id" "${watched_decision#*:}" \
                "$decision_ticks" "$decision_replies" "$watermark_decisions" "$decision_id_replies")" || continue
            if watch_wake_decision_answered "$pr_number" "$decision_id" "$decision_choice" "$reported_decisions"; then
                reported_decisions="${reported_decisions:+${reported_decisions},}${decision_id}"
                has_reported=1
            fi
        done
    fi

    # A decision asked in a spec document is answered by a reply naming it, on
    # the state line, or by a box ticked in its file. Ticking one is a commit, so
    # the files are read only when the head moved off the one they were last
    # read at, each once however many decisions it holds. A failed read leaves
    # that head unrecorded, so the next poll reads again.
    if [ -n "$watermark_doc_decisions" ]; then
        is_doc_read_due=""
        [ "$head_sha" != "$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_DOC_READ_FILE" HEAD)" ] && is_doc_read_due=1
        is_doc_read_failed=""
        read_doc_paths=()
        read_doc_texts=()
        read_doc_count=0
        IFS=',' read -ra watched_doc_decisions <<< "$watermark_doc_decisions"
        for watched_doc_decision in ${watched_doc_decisions[@]+"${watched_doc_decisions[@]}"}; do
            decision_id="${watched_doc_decision%%:*}"
            doc_path="${watched_doc_decision#*:}"
            case ",${reported_decisions}," in
                *",${decision_id},"*) continue ;;
            esac
            decision_choice="$(watch_decision_choice "$decision_id" 0 "" "" "" "$decision_id_replies")"
            if [ -z "$decision_choice" ] && [ -n "$is_doc_read_due" ]; then
                doc_text=""
                doc_index=0
                while [ "$doc_index" -lt "$read_doc_count" ] && [ "${read_doc_paths[$doc_index]}" != "$doc_path" ]; do
                    doc_index=$((doc_index + 1))
                done
                if [ "$doc_index" -lt "$read_doc_count" ]; then
                    doc_text="${read_doc_texts[$doc_index]}"
                else
                    doc_text="$(watch_fetch_doc_text "$repo" "$head_sha" "$doc_path" "$slot")" || { is_doc_read_failed=1; doc_text=""; }
                    read_doc_paths[$read_doc_count]="$doc_path"
                    read_doc_texts[$read_doc_count]="$doc_text"
                    read_doc_count=$((read_doc_count + 1))
                fi
                decision_choice="$(watch_doc_decision_choice "$doc_text" "$decision_id")"
            fi
            if watch_wake_decision_answered "$pr_number" "$decision_id" "$decision_choice" "$reported_decisions"; then
                reported_decisions="${reported_decisions:+${reported_decisions},}${decision_id}"
                has_reported=1
            fi
        done
        [ -n "$is_doc_read_due" ] && [ -z "$is_doc_read_failed" ] && watch_record_doc_read_head "$slot" "$head_sha"
    fi

    # A decision asked on the Linear issue is answered in its thread there, which
    # no PR poll sees, so the bundle reads the issue; it records nothing, leaving
    # that to the tick. A failed read is logged and polled again later: a key
    # missing where this loop runs must neither end the watch nor wake it. A
    # missing last_seen.json goes in empty, so the bundle says it could not read it.
    # A PR reply naming the decision answers it too; that costs no Linear call, so
    # it is read on every poll.
    if [ -n "$watermark_ticket_decisions" ]; then
        IFS=',' read -ra watched_ticket_decisions <<< "$watermark_ticket_decisions"
        for watched_ticket_decision in ${watched_ticket_decisions[@]+"${watched_ticket_decisions[@]}"}; do
            decision_id="${watched_ticket_decision%%:*}"
            decision_choice="$(watch_decision_choice "$decision_id" 0 "" "" "" "$decision_id_replies")" || continue
            if watch_wake_decision_answered "$pr_number" "$decision_id" "$decision_choice" "$reported_decisions"; then
                reported_decisions="${reported_decisions:+${reported_decisions},}${decision_id}"
                has_reported=1
            fi
        done
        if [ $((ticket_poll_iteration % TICKET_POLL_EVERY_ITERATIONS)) -eq 0 ]; then
            ticket_last_seen_file="$last_seen_file"
            [ -f "$ticket_last_seen_file" ] || ticket_last_seen_file=/dev/null
            while IFS= read -r ticket_line; do
                ticket_line="${ticket_line%$'\r'}"
                case "$ticket_line" in
                    "ANSWERED id="*)
                        ticket_answer="${ticket_line#ANSWERED id=}"
                        decision_id="${ticket_answer%% choice=*}"
                        decision_choice="${ticket_answer#* choice=}"
                        if watch_wake_decision_answered "$pr_number" "$decision_id" "$decision_choice" "$reported_decisions"; then
                            reported_decisions="${reported_decisions:+${reported_decisions},}${decision_id}"
                            has_reported=1
                        fi
                        ;;
                    "ERROR "*) echo "$(date -u +%FT%TZ) ${ticket_line}" >> "${slot}/watch-fetch.log" ;;
                esac
            done < <(node "$verdict_script" ticket-answers --pr-key "${repo}#${pr_number}" < "$ticket_last_seen_file" 2>/dev/null)
        fi
        ticket_poll_iteration=$((ticket_poll_iteration + 1))
    fi

    if [ -n "$has_reported" ]; then
        watch_record_reported "$slot" "$(higher_id "$latest_review" "$reported_review")" \
            "$(higher_id "$latest_comment" "$reported_comment")" \
            "$(higher_id "$latest_conversation" "$reported_conversation")" "$unresolved_threads" \
            "$floor_ci_red" "$floor_rebase" "$floor_blocked_digest" "$floor_blocked_for" "$floor_ci_retry_at" \
            "$reported_decisions"
        exit 0
    fi

    pause "$MUGGLE_PR_WATCH_POLL_INTERVAL"
done
