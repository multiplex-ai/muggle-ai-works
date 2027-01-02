import { claudeJob, ledger, prsJson, slotState } from "./fixture-content.js";
import type { FixtureFile, FixtureStep } from "./types.js";

/** The fixture's folder under the OS temp dir. */
export const BOARD_FIXTURE_DIR_NAME = "muggle-board-fixture";

/** The fake home inside the fixture's folder. */
export const BOARD_FIXTURE_HOME_DIR_NAME = "home";

/** A marker in fixture content the seeding replaces with the ISO time that many minutes before now. */
export const FIXTURE_TIME_MARKER = /@@AGO_(\d+)@@/g;

const WORK_ACCOUNT = "acc-work-0001-aaaa";
const PERSONAL_ACCOUNT = "acc-personal-0002-bbbb";
const CODEX_ACCOUNT = "user-openai-0003-cccc";
const CSV_SESSION = "11111111-1111-4111-8111-111111111111";
const GMAIL_SESSION = "22222222-2222-4222-8222-222222222222";
const RELEASE_SESSION = "33333333-3333-4333-8333-333333333333";
const BACKFILL_SESSION = "44444444-4444-4444-8444-444444444444";
const CODEX_SESSION = "019a0000-0000-7000-8000-000000000005";

/** The fixture's sample session ids, for tests that look tasks up. */
export const FIXTURE_SESSION_IDS = {
  csv: CSV_SESSION,
  gmail: GMAIL_SESSION,
  release: RELEASE_SESSION,
  backfill: BACKFILL_SESSION,
  codex: CODEX_SESSION,
} as const;

const CSV_PR = "https://github.com/multiplex-ai/muggle-ai-works/pull/1201";
const NEWSLETTER_LEDGER = [
  { kind: "task", at: "@@AGO_90@@", goal: "Weekly newsletter draft" },
  { kind: "session", at: "@@AGO_90@@", sessionId: CODEX_SESSION },
  { kind: "deliverable", at: "@@AGO_40@@", deliverableKind: "spec", title: "Issue draft", state: "drafting" },
];
const OAUTH_LEDGER = [
  { kind: "task", at: "@@AGO_30@@", goal: "Set the Google OAuth client" },
  { kind: "parent", at: "@@AGO_30@@", parentId: `claude:${GMAIL_SESSION}` },
  { kind: "deliverable", at: "@@AGO_25@@", deliverableKind: "milestone", title: "Google OAuth client set", state: "pending" },
];
const BACKFILL_JOB = {
  sessionId: BACKFILL_SESSION,
  name: "Backfill short IDs",
  intent: "Backfill the short IDs on prod and confirm every row has one",
  tempo: "idle",
  account: WORK_ACCOUNT,
  detail: "Backfill applied; waiting on the verification query",
  pullRequests: ["https://github.com/multiplex-ai/muggle-ai-prompt-service/pull/1300"],
};

/** Everything the fixture home holds when it starts. */
export const FIXTURE_FILES: readonly FixtureFile[] = [
  { path: ".claude.json", content: JSON.stringify({ oauthAccount: { accountUuid: WORK_ACCOUNT, emailAddress: "work@example.com" } }), ageMinutes: 600 },
  {
    path: ".claude/jobs/a1b2c3d4/state.json",
    content: claudeJob({ sessionId: CSV_SESSION, name: "Ship CSV export", intent: "Build the CSV export on the runs table and put up a PR", state: "working", tempo: "active", account: WORK_ACCOUNT, ageMinutes: 2, detail: "CSV export PR open; E2E passing", pullRequests: [CSV_PR] }),
    ageMinutes: 2,
  },
  {
    path: ".claude/jobs/b2c3d4e5/state.json",
    content: claudeJob({ sessionId: GMAIL_SESSION, name: "Gmail inbox with your own Google client", intent: "Let users connect Gmail with their own Google OAuth client", state: "working", tempo: "idle", account: PERSONAL_ACCOUNT, ageMinutes: 20, detail: "Grant endpoint PR open; a decision waits on the PR", pullRequests: [] }),
    ageMinutes: 20,
  },
  {
    path: ".claude/jobs/c3d4e5f6/state.json",
    content: claudeJob({ sessionId: RELEASE_SESSION, name: "Studio release 1.31", intent: "Cut Studio 1.31 with the installer signing fix", state: "blocked", tempo: "idle", account: WORK_ACCOUNT, ageMinutes: 60, detail: "Installer signing E2E red", pullRequests: [] }),
    ageMinutes: 60,
  },
  { path: ".claude/jobs/d4e5f6a7/state.json", content: claudeJob({ ...BACKFILL_JOB, state: "working", ageMinutes: 45 }), ageMinutes: 45 },
  {
    path: `.codex/sessions/2027/01/01/rollout-2027-01-01T08-00-00-${CODEX_SESSION}.jsonl`,
    content: [
      JSON.stringify({ type: "session_meta", payload: { id: CODEX_SESSION, cwd: "/work/muggle-newsletter", creator_account_id: CODEX_ACCOUNT } }),
      JSON.stringify({ type: "event_msg", payload: { type: "task_started" } }),
      "",
    ].join("\n"),
    ageMinutes: 1,
  },
  { path: ".muggle-ai/muggle-do/sessions/fixture-csv-export/state.md", content: slotState("fixture-csv-export", "CSV export from the runs table"), ageMinutes: 30 },
  { path: ".muggle-ai/muggle-do/sessions/fixture-csv-export/prs.json", content: prsJson("multiplex-ai/muggle-ai-works", 1201, "open"), ageMinutes: 10 },
  { path: ".muggle-ai/muggle-do/sessions/fixture-csv-export/owner.json", content: JSON.stringify({ session_id: CSV_SESSION }), ageMinutes: 30 },
  { path: ".muggle-ai/muggle-do/sessions/fixture-csv-export/watch-heartbeat", content: "", ageMinutes: 1 },
  {
    path: ".muggle-ai/muggle-do/sessions/fixture-csv-export/iterations/001.md",
    content: "# Iteration 001\n\nStage 5 done — vitest exit 0, 42 passed\nStage 5.5 done — PR opened\nStage 6 done — E2E PASS 4/4 (runId run-csv-1)\nStage 7 done — walkthrough settled PASS\n",
    ageMinutes: 8,
  },
  {
    path: ".muggle-ai/muggle-do/sessions/fixture-csv-export-design/state.md",
    content: slotState("fixture-csv-export-design", "CSV export design", ["**Design PR for:** fixture-csv-export", "**Design doc:** product/csv-export-design.md"]),
    ageMinutes: 300,
  },
  { path: ".muggle-ai/muggle-do/sessions/fixture-csv-export-design/prs.json", content: prsJson("multiplex-ai/muggle-ai-brain", 501, "merged"), ageMinutes: 240 },
  { path: ".muggle-ai/muggle-do/sessions/fixture-gmail-grant/state.md", content: slotState("fixture-gmail-grant", "Grant endpoint in the backend"), ageMinutes: 40 },
  { path: ".muggle-ai/muggle-do/sessions/fixture-gmail-grant/prs.json", content: prsJson("multiplex-ai/muggle-ai-prompt-service", 627, "open"), ageMinutes: 40 },
  { path: ".muggle-ai/muggle-do/sessions/fixture-gmail-grant/owner.json", content: JSON.stringify({ session_id: GMAIL_SESSION }), ageMinutes: 40 },
  { path: ".muggle-ai/muggle-do/sessions/fixture-gmail-grant/watch-heartbeat", content: "", ageMinutes: 1 },
  {
    path: ".muggle-ai/muggle-do/sessions/fixture-gmail-grant/last_seen.json",
    content: JSON.stringify({ "multiplex-ai/muggle-ai-prompt-service#627": { decisions: { "scope-1": { state: "open", question: "Which scopes?" } } } }),
    ageMinutes: 15,
  },
  { path: ".muggle-ai/muggle-do/sessions/fixture-installer-signing/state.md", content: slotState("fixture-installer-signing", "Installer signing fix"), ageMinutes: 70 },
  { path: ".muggle-ai/muggle-do/sessions/fixture-installer-signing/prs.json", content: prsJson("multiplex-ai/muggle-ai-studio", 1402, "open"), ageMinutes: 70 },
  { path: ".muggle-ai/muggle-do/sessions/fixture-installer-signing/owner.json", content: JSON.stringify({ session_id: RELEASE_SESSION }), ageMinutes: 70 },
  { path: ".muggle-ai/muggle-do/sessions/fixture-installer-signing/result.md", content: "# Result\n\n[E2E FAILING] the installer signing case failed twice\n", ageMinutes: 65 },
  { path: ".muggle-ai/muggle-do/sessions/fixture-backfill/state.md", content: slotState("fixture-backfill", "Short-ID backfill script"), ageMinutes: 120 },
  { path: ".muggle-ai/muggle-do/sessions/fixture-backfill/prs.json", content: prsJson("multiplex-ai/muggle-ai-prompt-service", 1300, "merged"), ageMinutes: 100 },
  { path: ".muggle-ai/muggle-do/sessions/fixture-backfill/owner.json", content: JSON.stringify({ session_id: BACKFILL_SESSION }), ageMinutes: 120 },
  {
    path: ".muggle-ai/board/ledger/rotate-keys.jsonl",
    content: ledger([
      { kind: "task", at: "@@AGO_300@@", goal: "Rotate leaked API keys" },
      { kind: "deliverable", at: "@@AGO_300@@", deliverableKind: "milestone", title: "Keys rotated", state: "pending" },
    ]),
    ageMinutes: 300,
  },
  {
    path: ".muggle-ai/board/ledger/release-notes.jsonl",
    content: ledger([
      { kind: "task", at: "@@AGO_1900@@", goal: "Publish the 1.30 release notes" },
      { kind: "deliverable", at: "@@AGO_1800@@", deliverableKind: "milestone", title: "Release notes published", state: "done" },
    ]),
    ageMinutes: 1800,
  },
  { path: ".muggle-ai/board/ledger/newsletter.jsonl", content: ledger(NEWSLETTER_LEDGER), ageMinutes: 40 },
  { path: ".muggle-ai/board/ledger/oauth-client.jsonl", content: ledger(OAUTH_LEDGER), ageMinutes: 25 },
  {
    path: ".muggle-ai/board/layout.json",
    content: JSON.stringify({
      buckets: [
        { id: "unsorted", name: "Unsorted", color: "#7a7a80", behavior: "key-milestones" },
        { id: "b-now", name: "Now", color: "#d9542b", behavior: "closely-follow" },
        { id: "b-ship", name: "Shipping", color: "#2b6fd9", behavior: "key-milestones" },
        { id: "b-bg", name: "Background", color: "#2f9460", behavior: "fully-completed" },
      ],
      taskBuckets: {
        "slot:fixture-csv-export": "b-ship",
        [`claude:${CSV_SESSION}`]: "b-ship",
        "slot:fixture-gmail-grant": "b-now",
        [`claude:${GMAIL_SESSION}`]: "b-now",
        "slot:fixture-installer-signing": "b-now",
        [`claude:${RELEASE_SESSION}`]: "b-now",
        "slot:fixture-backfill": "b-bg",
        [`claude:${BACKFILL_SESSION}`]: "b-bg",
        "task:newsletter": "b-bg",
      },
      positions: { graph: {}, buckets: {} },
      parentLinks: {},
    }),
    ageMinutes: 600,
  },
];

/** The updates "simulate an update" applies, in order. */
export const FIXTURE_STEPS: readonly FixtureStep[] = [
  {
    description: "PR muggle-ai-works#1201 merged",
    files: [{ path: ".muggle-ai/muggle-do/sessions/fixture-csv-export/prs.json", content: prsJson("multiplex-ai/muggle-ai-works", 1201, "merged"), ageMinutes: 0 }],
  },
  {
    description: "Google OAuth client set",
    files: [
      {
        path: ".muggle-ai/board/ledger/oauth-client.jsonl",
        content: ledger([...OAUTH_LEDGER, { kind: "deliverable", at: "@@AGO_0@@", deliverableKind: "milestone", title: "Google OAuth client set", state: "done" }]),
        ageMinutes: 0,
      },
    ],
  },
  {
    description: "Newsletter issue draft sent for review",
    files: [
      {
        path: ".muggle-ai/board/ledger/newsletter.jsonl",
        content: ledger([...NEWSLETTER_LEDGER, { kind: "deliverable", at: "@@AGO_0@@", deliverableKind: "spec", title: "Issue draft", state: "in-review" }]),
        ageMinutes: 0,
      },
    ],
  },
  {
    description: "Short-ID backfill verified: the task and its sub-task are done",
    files: [{ path: ".claude/jobs/d4e5f6a7/state.json", content: claudeJob({ ...BACKFILL_JOB, state: "done", detail: "Every row has a short ID", ageMinutes: 0 }), ageMinutes: 0 }],
  },
];
