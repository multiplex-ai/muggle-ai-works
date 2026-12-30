#!/usr/bin/env bash
# One read of a pull request's watch-relevant state, shared by the loop that
# polls it and the arm step that seeds its watermark.
#
# Both must see the PR through exactly the same projection: the watermark is a
# set of floors taken from these fields, and a floor read through a different
# shape than the one it is later compared against is worse than no floor at all.
# Keeping the query in one place is what makes "seed from the drain's own read"
# a fact rather than an instruction.

watch_fetch_state() {
    local repo="$1" pr_number="$2" slot="$3" state_projection="$4"
    gh api graphql -F owner="${repo%%/*}" -F name="${repo##*/}" -F number="$pr_number" -f query='
query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      state
      headRefOid
      baseRef { target { oid } }
      mergeable
      commits(last: 1) {
        nodes {
          commit {
            statusCheckRollup {
              contexts(first: 100) {
                nodes {
                  __typename
                  ... on CheckRun { databaseId name status conclusion }
                  ... on StatusContext { context state }
                }
              }
            }
          }
        }
      }
      reviews(last: 20, states: [COMMENTED, APPROVED, CHANGES_REQUESTED, DISMISSED]) { nodes { databaseId body state comments { totalCount } } }
      reviewThreads(first: 100) {
        nodes {
          id
          isResolved
          isOutdated
          comments(last: 1) { nodes { databaseId body pullRequestReview { databaseId state } } }
        }
      }
      comments(last: 50) { nodes { databaseId body createdAt lastEditedAt authorAssociation author { __typename login } } }
      author { login }
    }
  }
}' --jq "$state_projection" 2>"${slot}/${MUGGLE_PR_WATCH_FETCH_ERROR_FILE}"
    local fetch_status=$?
    cat "${slot}/${MUGGLE_PR_WATCH_FETCH_ERROR_FILE}" >> "${slot}/watch-fetch.log" 2>/dev/null
    return "$fetch_status"
}

# The last state fetch's stderr, kept apart from the log so the loop can tell a
# spent rate limit from any other failure.
MUGGLE_PR_WATCH_FETCH_ERROR_FILE="watch-fetch.err"

# True when the last state fetch failed on a rate limit: the primary one's
# "API rate limit exceeded" (HTTP 403, REST or GraphQL) or a secondary one.
watch_fetch_was_rate_limited() {
    local slot="$1"
    grep -qi 'rate limit' "${slot}/${MUGGLE_PR_WATCH_FETCH_ERROR_FILE}" 2>/dev/null
}

# Prints the epoch second the latest spent quota (core or graphql) resets;
# nothing when none is spent, as a secondary limit leaves them, or the read
# fails. GitHub does not count reads of the rate limit against it.
watch_fetch_rate_limit_reset() {
    local slot="$1"
    gh api rate_limit --jq '[.resources.core, .resources.graphql] | map(select(.remaining == 0) | .reset) | max // empty' \
        2>>"${slot}/watch-fetch.log"
}

# Appends the blind window a spent rate limit cost the loop to watch-fetch.log,
# as `BLIND pr=<n> from=<iso> to=<iso>`.
watch_log_blind_window() {
    local slot="$1" pr_number="$2" since="$3" until="$4"
    echo "BLIND pr=${pr_number} from=$(watch_epoch_iso "$since") to=$(watch_epoch_iso "$until")" >> "${slot}/watch-fetch.log"
}

# An epoch second as ISO-8601 UTC, through GNU date or BSD date.
watch_epoch_iso() {
    date -u -d "@$1" +%FT%TZ 2>/dev/null || date -u -r "$1" +%FT%TZ
}

# behind_by needs its own call — see watch_wake_rebase for why no field on the
# PR carries it. The loop makes it only when the head/base-tip pair moved, so the
# steady state stays one request per iteration.
watch_fetch_behind_count() {
    local repo="$1" base_branch="$2" head_sha="$3" slot="$4"
    gh api "repos/${repo}/compare/${base_branch}...${head_sha}" --jq '.behind_by' 2>>"${slot}/watch-fetch.log"
}

# Prints `muggle decision read`'s DECISION line for decision `decision_id`
# alone. Naming it keeps the read off every other decision on the PR: a read of
# all of them posts receipts, marks spec blocks in the working tree and takes
# defaults, which is the session's work, never the loop's. The read records the
# Slack decision it settles, as the tick's own read would. Its stderr, naming a
# decision it could not settle, goes to watch-fetch.log; with no muggle on PATH
# it prints nothing and logs why.
watch_fetch_decision_read() {
    local slot="$1" repo="$2" pr_number="$3" decision_id="$4"
    if ! command -v muggle >/dev/null 2>&1; then
        echo "$(date -u +%FT%TZ) muggle not on PATH — Slack decisions not read" >> "${slot}/watch-fetch.log"
        return 1
    fi
    muggle decision read --slot "$slot" --repo "$repo" --pr "$pr_number" --id "$decision_id" 2>>"${slot}/watch-fetch.log"
}

# Prints the text of the spec document at `path` as commit `ref` holds it;
# prints nothing for a file missing there, and fails when the read did. GraphQL
# answers a missing file with a null object in a successful response, where the
# contents API answers 404, which a failed call also gives. Text GitHub cut short
# fails too: a partial block must not read as the owner's answer.
watch_fetch_doc_text() {
    local repo="$1" ref="$2" path="$3" slot="$4"
    gh api graphql -f owner="${repo%%/*}" -f name="${repo##*/}" -f expression="${ref}:${path}" -f query='
query($owner: String!, $name: String!, $expression: String!) {
  repository(owner: $owner, name: $name) { object(expression: $expression) { ... on Blob { text isTruncated } } }
}' --jq 'if .data.repository.object.isTruncated == true then error("spec document text truncated") else (.data.repository.object.text // empty) end' 2>>"${slot}/watch-fetch.log"
}
