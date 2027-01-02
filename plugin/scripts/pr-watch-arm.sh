#!/usr/bin/env bash
# Arm the watch on one pull request: read its state once, report what is already
# outstanding, seed the watermark from that same read, and start the loop.
#
# Arming used to be three prose steps a caller performed by hand, and skipping
# the middle one — writing watch-watermark.env — produced a loop that held its
# PID lease and touched its heartbeat while polling nothing, reporting nothing
# and never reaching its terminal check. Every health signal said fine. Doing
# the three steps here, in one command, is what makes that unskippable.
#
# A first arm takes its floors from the drain's own read rather than from a fresh
# fetch afterwards: anything that lands between the two would otherwise be marked
# seen without ever being reported. A re-arm keeps the review, comment and thread
# floors the session already holds, for the same reason.
#
# Neither may sit above feedback nobody handled. The read's own ids are not the
# handled ones: a comment posted before the slot was bootstrapped is in the read,
# so a first arm floored it, and the loop never reported it while it reported
# every rebase and red check after it. Each floor is capped just below the
# lowest feedback last_seen.json does not record as handled or escalated, and
# the drain names that feedback first, since reviews preempt CI and rebase.
#
# A stale branch is floored only when the slot proves a rebase ran for it, and a
# red head only once fix-ci is finished with it — escalated, or out of attempts.
# Flooring whatever was outstanding at arm time let a session that never rebased
# or fixed anything re-arm at every rollover and silence the loop each time; the
# drain line said "handled" and nothing checked. A bare attempt count is no
# better proof for CI: writing it costs nothing and changes nothing on the PR.
set -uo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

slot="" repo="" pr_number="" base_branch="" owner_session="" exec_loop=1

while [ $# -gt 0 ]; do
    case "$1" in
        --slot) slot="$2"; shift 2 ;;
        --repo) repo="$2"; shift 2 ;;
        --pr) pr_number="$2"; shift 2 ;;
        --base) base_branch="$2"; shift 2 ;;
        --owner) owner_session="$2"; shift 2 ;;
        --no-exec) exec_loop=0; shift ;;
        *) echo "pr-watch-arm: unknown argument $1" >&2; exit 2 ;;
    esac
done

if [ -z "$slot" ] || [ -z "$repo" ] || [ -z "$pr_number" ] || [ -z "$base_branch" ]; then
    echo "usage: pr-watch-arm.sh --slot <dir> --repo <owner/repo> --pr <n> --base <branch> [--owner <session-id>] [--no-exec]" >&2
    exit 2
fi

for lib in pr-watch-guards.sh pr-watch-events.sh pr-watch-fetch.sh pr-watch-due.sh pr-watch-floors.sh pr-watch-qos.sh; do
    if [ ! -f "${script_dir}/${lib}" ]; then
        echo "pr-watch-arm: missing ${lib} beside this script" >&2
        exit 2
    fi
    # shellcheck source=/dev/null
    . "${script_dir}/${lib}"
done

for companion in pr-watch-state.jq pr-watch-verdict.mjs; do
    if [ ! -f "${script_dir}/${companion}" ]; then
        echo "pr-watch-arm: missing ${companion} beside this script" >&2
        exit 2
    fi
done
state_projection="$(cat "${script_dir}/pr-watch-state.jq")"

# Claim the slot for its owner: the session --owner names, else this session.
# The muggle watch service arms outside every session, so it passes the owner
# the slot already records; without it every loop the service restarted left
# its slot unowned. watcher_lease_is_foreign reads an absent
# owner.json as "not foreign", so a slot armed without one leases itself to a
# live PID nothing can classify: once the arming session dies its watcher polls
# into a closed pipe, and every later arm skips the slot as already owned until
# the loop's monitor window ends it. An unset id writes nothing rather than a placeholder
# — reconcile reads any id it does not recognise as another session's claim, and
# a bogus one would strand the slot exactly as an absent file does.
#
# With is_service_kept other than 1 the slot is claimed but not registered.
claim_slot_owner() {
    local is_service_kept="$1"
    local claimed_at prior_codex=""
    [ -n "$owner_session" ] || owner_session="${CLAUDE_CODE_SESSION_ID:-${CODEX_SESSION_ID:-}}"
    if [ -n "$owner_session" ]; then
        claimed_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
        # Keep the host when the service re-arms the same owner outside its session.
        if [ -s "$slot/owner.json" ]; then
            prior_codex="$(node -e 'const o=JSON.parse(require("fs").readFileSync(0,"utf8")); if(o.host==="codex")process.stdout.write(o.session_id)' < "$slot/owner.json" 2>/dev/null || true)"
        fi
        if [ "$owner_session" = "${CODEX_SESSION_ID:-}" ] || [ "$owner_session" = "$prior_codex" ]; then
            printf '{\n  "session_id": "%s",\n  "host": "codex",\n  "claimed_at": "%s"\n}\n' "$owner_session" "$claimed_at" > "$slot/owner.json"
        else
            printf '{\n  "session_id": "%s",\n  "claimed_at": "%s"\n}\n' "$owner_session" "$claimed_at" > "$slot/owner.json"
        fi
        # Register the slot with the muggle watch service, which restarts the loop
        # outside every session if it dies and wakes this owner only when that loop
        # reports on this PR. It lives in the slot, so a stop rename or a finalize
        # retires it with no extra call; an unowned slot has nobody to wake.
        [ "$is_service_kept" = "1" ] && printf '{\n  "registered_at": "%s",\n  "registered_by": "pr-watch-arm"\n}\n' \
            "$claimed_at" > "${slot}/watch-registration.json"
    else
        echo "pr-watch-arm: no --owner or host session id — slot left unowned, reconcile cannot re-arm it" >&2
    fi
    return 0
}

mkdir -p "$slot"

# A Codex owner arms without entering pr-watch-loop.sh. Acknowledge only
# reports that preceded this drain, never an event arriving during the fetch.
owner_drain=""
queued_before=""
output_before=""
if [ "$exec_loop" -eq 0 ] && [ -n "${CODEX_SESSION_ID:-}" ] && [ -z "${MUGGLE_PR_WATCH_LISTENER:-}" ] \
    && [ "${owner_session:-${CLAUDE_CODE_SESSION_ID:-$CODEX_SESSION_ID}}" = "$CODEX_SESSION_ID" ]; then
    owner_drain=1
    [ ! -s "$slot/watch-service.queued.out" ] || queued_before="$(cat "$slot/watch-service.queued.out")"
    [ ! -s "$slot/watch-service.out" ] || output_before="$(cat "$slot/watch-service.out")"
fi

acknowledge_owner_report() {
    local file="$1" before="$2"
    [ -n "$owner_drain" ] && [ -n "$before" ] && [ -s "$file" ] || return 0
    case $'\n'"$before" in
        *$'\nEVENT pr='"$pr_number "*|*$'\nTERMINAL pr='"$pr_number "*) ;;
        *) return 0 ;;
    esac
    [ "$(cat "$file")" = "$before" ] || return 0
    mv -f "$file" "$slot/watch-service.delivered.out"
}

pinned_token="$(gh auth token 2>/dev/null)"
[ -n "$pinned_token" ] && export GH_TOKEN="$pinned_token"

state_line="$(watch_fetch_state "$repo" "$pr_number" "$slot" "$state_projection")"
if [ -z "$state_line" ]; then
    echo "ARM-FAIL pr=$pr_number could not read PR state — refusing to arm a watch with no floors"
    exit 1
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
ci_red_key="$(watch_ci_red_key "$head_sha" "${STATE_FIELDS[10]-}")"
latest_conversation="${STATE_FIELDS[11]-}"
body_only_review_ids="${STATE_FIELDS[12]-}"
conversation_comment_ids="${STATE_FIELDS[13]-}"
unanswered_thread_comments="${STATE_FIELDS[14]-}"

# A merged PR is armed only while its slot still watches a build decision, and
# then for that decision alone: no review, CI or branch drain, nothing recorded
# due, since none of it is work on a merged PR. Its watermark carries the open
# decisions and its read's floors. It is claimed but not registered: the watch
# service keeps open PRs only, and a registration left from the PR's open life
# would also hide the slot from the session-start reconcile nudge, the path
# that re-arms this watch after a restart.
if [ "$pr_state" = "MERGED" ] || [ "$pr_state" = "CLOSED" ]; then
    post_merge_watch="none"
    [ "$pr_state" = "MERGED" ] \
        && post_merge_watch="$(watcher_post_merge_watch_state "$slot" "${repo}#${pr_number}" "${script_dir}/pr-watch-verdict.mjs")"
    if [ "$post_merge_watch" != "polling" ]; then
        echo "TERMINAL pr=$pr_number state=$pr_state$(watcher_post_merge_watch_suffix "$post_merge_watch") — nothing to arm"
        exit 0
    fi
    open_decisions=""
    while IFS= read -r evidence_line; do
        evidence_line="${evidence_line%$'\r'}"
        case "$evidence_line" in
            OPEN_DECISIONS=*) open_decisions="${evidence_line#OPEN_DECISIONS=}" ;;
        esac
    done < <(node "${script_dir}/pr-watch-verdict.mjs" arm-floors --pr-key "${repo}#${pr_number}" \
        --head "$head_sha" --rebase-key "${head_sha}..${base_tip_sha}" < "${slot}/last_seen.json" 2>/dev/null)
    {
        printf 'REV=%s\n' "${latest_review:-0}"
        printf 'COM=%s\n' "${latest_comment:-0}"
        printf 'CONV=%s\n' "${latest_conversation:-0}"
        printf 'THREADS="%s"\n' "$unresolved_threads"
        printf 'CIRED=""\nREBASED=""\nBLOCKED_CIDIGEST=""\nREBASE_HELD=""\nCI_RETRY_AT=""\n'
        printf 'DECISIONS="%s"\n' "$open_decisions"
        printf 'DOC_DECISIONS=""\n'
    } > "${slot}/watch-watermark.env"
    watch_record_due_work "$slot" "$head_sha" "" ""
    rm -f "${slot}/watch-registration.json"
    claim_slot_owner 0
    echo "DRAIN pr=$pr_number state=MERGED build decision watch — polling decisions [${open_decisions}] for their answer only"
    echo "ARMED pr=$pr_number watermark seeded at ${slot}/watch-watermark.env"
    [ "$exec_loop" -eq 1 ] || exit 0
    exec bash "${script_dir}/pr-watch-loop.sh" --slot "$slot" --repo "$repo" --pr "$pr_number" --base "$base_branch"
fi

ci_red_head=""
watch_checks_settled_red "$pending_checks" "$failed_checks" && ci_red_head="$head_sha"

# Keyed on the head/base-tip pair, so it re-arms when either moves.
rebase_key="${head_sha}..${base_tip_sha}"
rebase_due_key=""
behind_count="$(watch_fetch_behind_count "$repo" "$base_branch" "$head_sha" "$slot")"
watch_branch_needs_rebase "$mergeable" "$behind_count" && rebase_due_key="$rebase_key"

# Whether a rebase already ran for this key, whether fix-ci is done with this
# head, and the blocked
# fingerprint's digest. A slot re-armed while blocked keeps its resume probe
# live: empty is the not-blocked state, so seeding it empty would leave the loop
# asleep through the very CI move the block is waiting on.
#
# The verdict script rather than sed or jq: the fields sit under a per-PR key,
# jq is not guaranteed present, and a malformed file must read as nothing
# recorded rather than yield a partial match. The file goes in on stdin because
# Windows node cannot open the POSIX path Git Bash hands it. Any failure leaves
# every floor empty, which wakes the loop rather than silencing it.
last_seen_file="${slot}/last_seen.json"
[ -f "$last_seen_file" ] || last_seen_file=/dev/null
rebase_attempted=0
ci_settled=0
blocked_digest_floor=""
ci_retry_at=""
rebase_budget_exhausted=0
unhandled_review_ids=""
unhandled_conversation_ids=""
review_floor_ceiling=""
comment_floor_ceiling=""
conversation_floor_ceiling=""
forward_hold=0
open_decisions=""
open_doc_decisions=""
open_ticket_decisions=""
while IFS= read -r evidence_line; do
    evidence_line="${evidence_line%$'\r'}"
    case "$evidence_line" in
        REBASE_ATTEMPTED=*) rebase_attempted="${evidence_line#REBASE_ATTEMPTED=}" ;;
        CI_SETTLED=*) ci_settled="${evidence_line#CI_SETTLED=}" ;;
        BLOCKED_CIDIGEST=*) blocked_digest_floor="${evidence_line#BLOCKED_CIDIGEST=}" ;;
        CI_RETRY_AT=*) ci_retry_at="${evidence_line#CI_RETRY_AT=}" ;;
        REBASE_BUDGET_EXHAUSTED=*) rebase_budget_exhausted="${evidence_line#REBASE_BUDGET_EXHAUSTED=}" ;;
        UNHANDLED_REVIEW_IDS=*) unhandled_review_ids="${evidence_line#UNHANDLED_REVIEW_IDS=}" ;;
        UNHANDLED_CONVERSATION_IDS=*) unhandled_conversation_ids="${evidence_line#UNHANDLED_CONVERSATION_IDS=}" ;;
        REVIEW_FLOOR_CEILING=*) review_floor_ceiling="${evidence_line#REVIEW_FLOOR_CEILING=}" ;;
        COMMENT_FLOOR_CEILING=*) comment_floor_ceiling="${evidence_line#COMMENT_FLOOR_CEILING=}" ;;
        CONVERSATION_FLOOR_CEILING=*) conversation_floor_ceiling="${evidence_line#CONVERSATION_FLOOR_CEILING=}" ;;
        FORWARD_HOLD=*) forward_hold="${evidence_line#FORWARD_HOLD=}" ;;
        OPEN_DECISIONS=*) open_decisions="${evidence_line#OPEN_DECISIONS=}" ;;
        OPEN_DOC_DECISIONS=*) open_doc_decisions="${evidence_line#OPEN_DOC_DECISIONS=}" ;;
        OPEN_TICKET_DECISIONS=*) open_ticket_decisions="${evidence_line#OPEN_TICKET_DECISIONS=}" ;;
    esac
done < <(node "${script_dir}/pr-watch-verdict.mjs" arm-floors --pr-key "${repo}#${pr_number}" \
    --head "$head_sha" --rebase-key "$rebase_key" \
    --body-reviews "$body_only_review_ids" --conversation-comments "$conversation_comment_ids" \
    --unanswered-threads "$unanswered_thread_comments" < "$last_seen_file" 2>/dev/null)

has_unhandled_feedback=""
if [ -n "$unhandled_review_ids" ] || [ -n "$unhandled_conversation_ids" ]; then
    has_unhandled_feedback=1
fi
after_feedback=""
[ -n "$has_unhandled_feedback" ] && after_feedback=" after address-reviews"

ci_red_floor=""
[ -n "$ci_red_head" ] && [ "$ci_settled" = "1" ] && ci_red_floor="$ci_red_key"
rebase_floor=""
[ -n "$rebase_due_key" ] && [ "$rebase_attempted" = "1" ] && rebase_floor="$rebase_due_key"

# A PR that spent its catch-up rebase budget is held for its owner whether or not
# the branch is stale yet: the tick refuses every rebase until maxCatchUpRebases
# is raised, so announcing one — here or on the loop's next base move — only asks
# the session for work the verdict turns down. The next arm reads a raised cap.
rebase_held=""
[ "$rebase_budget_exhausted" = "1" ] && rebase_held="1"
recorded_rebase_due_key="$rebase_due_key"
[ -n "$rebase_held" ] && recorded_rebase_due_key=""

thread_count=0
[ -n "$unresolved_threads" ] && thread_count=$(printf '%s' "$unresolved_threads" | tr ';' '\n' | grep -c .)

# A record of the PR as armed, read from the watch's output when its loop ends.
# Printing wakes nobody: the session hears the watch only when the loop exits.
# Unattempted work is left unfloored, so the loop's first poll reports it and
# exits — that report is the wake.
echo "DRAIN pr=$pr_number state=$pr_state head=${head_sha:0:8}"
echo "DRAIN unresolved-threads=$thread_count latest-review=${latest_review:-0} latest-comment=${latest_comment:-0} latest-conversation-comment=${latest_conversation:-0}"
echo "DRAIN checks pending=${pending_checks:-0} failed=${failed_checks:-0} behind-base=${behind_count:-unknown} mergeable=${mergeable:-UNKNOWN}"
if [ -n "$has_unhandled_feedback" ]; then
    echo "DRAIN review feedback unhandled at arm time — reviews=[${unhandled_review_ids}] conversation=[${unhandled_conversation_ids}] not recorded handled in last_seen.json, not floored: dispatch address-reviews"
fi
# While the forward stages own the PR the tick defers every cycle, so a red head
# or a stale branch is not work to dispatch: Stage 6 is about to run the expected
# red walkthrough. The hold is not copied into the watermark: the loop reads it
# from last_seen.json each poll, so the Stage 8 handoff lifting it reaches a
# loop already running, whose next poll reports whatever is then due.
forward_hold_flag=""
[ "$forward_hold" = "1" ] && forward_hold_flag="1"
if [ -n "$forward_hold_flag" ] && { [ -n "$ci_red_head" ] || [ -n "$rebase_due_key" ]; }; then
    echo "DRAIN held for forward stages — ci red and branch standing not dispatched; reviews still wake"
elif [ -n "$ci_red_head" ]; then
    if [ -n "$ci_red_floor" ]; then
        echo "DRAIN ci red at arm time — fix-ci escalated or spent its attempts on head ${head_sha:0:8}, floored"
    else
        echo "DRAIN ci red at arm time — fix-ci not finished with head ${head_sha:0:8}, not floored: dispatch fix-ci${after_feedback}"
    fi
fi
if [ -z "$forward_hold_flag" ] && [ -n "$rebase_due_key" ]; then
    if [ -n "$rebase_held" ]; then
        echo "DRAIN branch stale at arm time — catch-up rebase budget spent (maxCatchUpRebases), held for the owner: no rebase to dispatch"
    elif [ -n "$rebase_floor" ]; then
        echo "DRAIN branch stale at arm time — a rebase already ran for key ${rebase_due_key}, floored"
    else
        echo "DRAIN branch stale at arm time — no rebase attempt recorded for key ${rebase_due_key}, not floored: dispatch rebase${after_feedback}"
    fi
fi

# A re-arm carries the review, comment, conversation and thread floors forward. The session
# advanced them past what it handled, so anything newer — a review landing
# between its last tick's read and this one — is above them, and the loop's
# first poll reports it. Seeding them from this read would floor that review
# unseen. Only a first arm, with nothing handled yet, takes them from its read.
review_floor="${latest_review:-0}"
comment_floor="${latest_comment:-0}"
conversation_floor="${latest_conversation:-0}"
threads_floor="$unresolved_threads"
if [ -f "${slot}/watch-watermark.env" ]; then
    review_floor="$(watch_read_slot_value "$slot" watch-watermark.env REV)"
    comment_floor="$(watch_read_slot_value "$slot" watch-watermark.env COM)"
    # A watermark from before conversation comments were watched has no floor
    # to carry, so this drain's read is the first one it gets.
    if watch_slot_has_key "$slot" watch-watermark.env CONV; then
        conversation_floor="$(watch_read_slot_value "$slot" watch-watermark.env CONV)"
    fi
    threads_floor="$(watch_threads_still_unresolved \
        "$(watch_read_slot_value "$slot" watch-watermark.env THREADS)" "$unresolved_threads")"
fi

# Prints `floor`, lowered to `ceiling` when one is set and is lower.
floor_capped_at() {
    local floor="${1:-0}" ceiling="$2"
    if [ -n "$ceiling" ] && [ "$ceiling" -lt "$floor" ] 2>/dev/null; then printf '%s' "$ceiling"; else printf '%s' "$floor"; fi
}
review_floor="$(floor_capped_at "$review_floor" "$review_floor_ceiling")"
comment_floor="$(floor_capped_at "$comment_floor" "$comment_floor_ceiling")"
conversation_floor="$(floor_capped_at "$conversation_floor" "$conversation_floor_ceiling")"

{
    printf 'REV=%s\n' "${review_floor:-0}"
    printf 'COM=%s\n' "${comment_floor:-0}"
    printf 'CONV=%s\n' "${conversation_floor:-0}"
    printf 'THREADS="%s"\n' "$threads_floor"
    printf 'CIRED="%s"\n' "$ci_red_floor"
    printf 'REBASED="%s"\n' "$rebase_floor"
    printf 'BLOCKED_CIDIGEST="%s"\n' "$blocked_digest_floor"
    printf 'REBASE_HELD="%s"\n' "$rebase_held"
    printf 'CI_RETRY_AT="%s"\n' "$ci_retry_at"
    printf 'DECISIONS="%s"\n' "$open_decisions"
    printf 'DOC_DECISIONS="%s"\n' "$open_doc_decisions"
    printf 'TICKET_DECISIONS="%s"\n' "$open_ticket_decisions"
} > "${slot}/watch-watermark.env"

# The loop fires only above both this watermark and watch-reported.env, so a
# reported floor past the same feedback silences it just as surely: a loop that
# once reported a comment nobody answered left the next loop quiet on it, and
# only the drain line, which a busy session reads past, still named it. Being
# reported is not being handled, so the reported floors are capped the same way.
# A service arm over a report still queued for the owner leaves them: that
# report already wakes the owner, and repeating it each service tick would only
# churn the loop.
if [ -f "${slot}/${MUGGLE_PR_WATCH_REPORTED_FILE}" ] && [ -n "$has_unhandled_feedback" ] \
    && ! { [ -n "${MUGGLE_PR_WATCH_LISTENER:-}" ] && [ -s "${slot}/watch-service.queued.out" ]; }; then
    watch_record_reported "$slot" \
        "$(floor_capped_at "$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_REPORTED_FILE" REV)" "$review_floor_ceiling")" \
        "$(floor_capped_at "$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_REPORTED_FILE" COM)" "$comment_floor_ceiling")" \
        "$(floor_capped_at "$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_REPORTED_FILE" CONV)" "$conversation_floor_ceiling")" \
        "$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_REPORTED_FILE" THREADS)" \
        "$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_REPORTED_FILE" CIRED)" \
        "$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_REPORTED_FILE" REBASED)" \
        "$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_REPORTED_FILE" BLOCKED_CIDIGEST)" \
        "$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_REPORTED_FILE" BLOCKED_FOR)" \
        "$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_REPORTED_FILE" CI_RETRY_AT)" \
        "$(watch_read_slot_value "$slot" "$MUGGLE_PR_WATCH_REPORTED_FILE" DECISIONS_ANSWERED)"
fi

# Unhandled feedback goes on the due record with the arm read's lists, so the
# turn-end gate keeps it owed until last_seen.json records it handled.
due_feedback_reviews="" due_feedback_conversation="" due_feedback_threads=""
if [ -n "$has_unhandled_feedback" ]; then
    due_feedback_reviews="$body_only_review_ids"
    due_feedback_conversation="$conversation_comment_ids"
    due_feedback_threads="$unanswered_thread_comments"
fi
watch_record_due_work "$slot" "$head_sha" "$recorded_rebase_due_key" "$ci_red_head" \
    "$due_feedback_reviews" "$due_feedback_conversation" "$due_feedback_threads"
[ -n "$ci_red_head" ] && watch_qos_record ci-red-observed "$repo" "$pr_number" "$ci_red_head"

claim_slot_owner 1
acknowledge_owner_report "$slot/watch-service.queued.out" "$queued_before"
acknowledge_owner_report "$slot/watch-service.out" "$output_before"

watch_qos_record watch-armed "$repo" "$pr_number"
echo "ARMED pr=$pr_number watermark seeded at ${slot}/watch-watermark.env"

[ "$exec_loop" -eq 1 ] || exit 0

exec bash "${script_dir}/pr-watch-loop.sh" --slot "$slot" --repo "$repo" --pr "$pr_number" --base "$base_branch"
