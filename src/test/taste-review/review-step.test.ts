import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { hostname, tmpdir } from "os";
import { join } from "path";
import { writePreferences } from "../../../packages/mcps/src/shared/preferences-service.js";
import { PreferenceKey, PreferenceValue } from "../../../packages/mcps/src/shared/preferences-types.js";
import { getTasteReviewStatePath } from "../../../packages/mcps/src/shared/taste-profile/taste-paths.js";
import { appendTasteSignal, listTasteSignals } from "../../../packages/mcps/src/shared/taste-profile/taste-signal-journal.js";
import { TasteSignalKind } from "../../../packages/mcps/src/shared/taste-profile/types.js";
import { resolveCapturePaths } from "../../taste-capture/capture-paths.js";
import { recordModelCall } from "../../taste-capture/model-call-ceiling.js";
import { runReviewStep } from "../../taste-review/review-step.js";
import type { CommentJudgementRequest, ReviewDeps, ReviewState } from "../../taste-review/types.js";
import { conversationComment, emptyHost, fakeCommandRunner, lineComment, type FakeHost, type RecordedCommand } from "./fixtures.js";

const HOUR_MS = 60 * 60_000;
const OPT_IN_MS = Date.parse("2026-12-01T09:00:00.000Z");
const WRITTEN_AT = "2026-11-20T10:00:00Z";

let rootDirectory: string;
let dataDir: string;
let projectsDir: string;
let clockMs: number;
let preference: PreferenceValue;
let chatPreference: PreferenceValue;
let host: FakeHost;
let calls: RecordedCommand[];

const judgeComments = vi.fn<ReviewDeps["judgeComments"]>();

function acceptAll(request: CommentJudgementRequest): unknown[] {
  return request.candidates.map((_candidate, commentIndex) => ({
    commentIndex: commentIndex,
    authorship: "Person",
    isTaste: true,
    discipline: "Code",
    decided: "Asked for a clearer name",
  }));
}

function buildDeps(overrides: Partial<ReviewDeps> = {}): ReviewDeps {
  return {
    dataDir: dataDir,
    claudeProjectsDir: projectsDir,
    readCollectionPreference: () => preference,
    readChatCapturePreference: () => chatPreference,
    isUsageNearLimit: () => false,
    judgeComments: judgeComments,
    resolveProjectId: () => "project-1",
    runCommand: fakeCommandRunner(host, calls),
    nowMs: () => clockMs,
    ...overrides,
  };
}

function workIn(name: string, originUrl: string): void {
  const cwd = join(rootDirectory, "work", name);
  mkdirSync(cwd, { recursive: true });
  const transcriptDirectory = join(projectsDir, name);
  mkdirSync(transcriptDirectory, { recursive: true });
  writeFileSync(join(transcriptDirectory, "s1.jsonl"), `${JSON.stringify({ type: "user", cwd: cwd })}\n`);
  host.origins[cwd] = originUrl;
}

function listingCalls(): RecordedCommand[] {
  return calls.filter((call) => call.executable !== "git" && call.args[0] === "api" && call.args[3] !== "user");
}

function providerCalls(): RecordedCommand[] {
  return calls.filter((call) => call.executable !== "git" && call.args[0] === "api");
}

function collected() {
  return listTasteSignals({ kind: TasteSignalKind.ReviewComment }, dataDir);
}

function readState(): ReviewState {
  return JSON.parse(readFileSync(getTasteReviewStatePath(dataDir), "utf-8")) as ReviewState;
}

function tick(overrides: Partial<ReviewDeps> = {}): void {
  runReviewStep(buildDeps(overrides));
}

beforeEach(() => {
  rootDirectory = mkdtempSync(join(tmpdir(), "review-step-"));
  dataDir = join(rootDirectory, "muggle");
  projectsDir = join(rootDirectory, "projects");
  mkdirSync(projectsDir, { recursive: true });
  clockMs = OPT_IN_MS;
  preference = PreferenceValue.Always;
  chatPreference = PreferenceValue.Ask;
  host = emptyHost();
  calls = [];
  workIn("app", "git@github.com:octo/app.git");
  judgeComments.mockReset();
  judgeComments.mockImplementation(acceptAll);
});

afterEach(() => {
  rmSync(rootDirectory, { recursive: true, force: true });
});

describe("runReviewStep: opt-in", () => {
  it.each([PreferenceValue.Ask, PreferenceValue.Never])("reads, runs and creates nothing under %s", (value) => {
    preference = value;
    host.lineComments = [lineComment(1, "rename d", WRITTEN_AT)];

    tick();

    expect(existsSync(dataDir)).toBe(false);
    expect(calls).toEqual([]);
    expect(judgeComments).not.toHaveBeenCalled();
  });

  it("creates its state at the opt-in and stamps every later write", () => {
    tick();
    const optInAt = new Date(OPT_IN_MS).toISOString();
    expect(readState()).toMatchObject({ collectSince: optInAt, createdAt: optInAt });

    clockMs += HOUR_MS;
    tick();
    expect(readState()).toMatchObject({ createdAt: optInAt, updatedAt: new Date(clockMs).toISOString() });
  });

  it("deletes its state when switched off and keeps what was collected", () => {
    host.lineComments = [lineComment(1, "rename d", WRITTEN_AT)];
    tick();

    preference = PreferenceValue.Never;
    tick();

    expect(existsSync(getTasteReviewStatePath(dataDir))).toBe(false);
    expect(collected()).toHaveLength(1);
  });

  it("writes nothing when switched off while the model is reading", () => {
    host.lineComments = [lineComment(1, "rename d", WRITTEN_AT)];
    judgeComments.mockImplementation((request) => {
      preference = PreferenceValue.Never;
      writePreferences({ [PreferenceKey.TasteReviewCollection]: PreferenceValue.Never }, dataDir);
      return acceptAll(request);
    });

    tick();

    expect(collected()).toEqual([]);
    expect(existsSync(getTasteReviewStatePath(dataDir))).toBe(false);
  });
});

describe("runReviewStep: collection", () => {
  it("journals the user's own words with what they answered, the comment URL and the project", () => {
    host.lineComments = [lineComment(1, "> why d?\n\nrename d to loadedUser, mail me at a@b.com\n\n```ts\nconst x = 1;\n```", WRITTEN_AT)];

    tick();

    expect(collected()).toEqual([
      {
        id: expect.stringMatching(/^ts_[0-9a-f]{12}$/),
        kind: "ReviewComment",
        text: "rename d to loadedUser, mail me at [REDACTED]",
        decided: "Asked for a clearer name",
        discipline: "Code",
        projectId: "project-1",
        sourceRef: "https://github.com/octo/app/pull/4#discussion_r1",
        isCollected: true,
        recordedAt: WRITTEN_AT,
        journaledAt: expect.any(String),
      },
    ]);
    const [candidate] = judgeComments.mock.calls[0][0].candidates;
    expect(candidate.context).toContain("Line comment on src/user.ts");
    expect(candidate.context).toContain("why d?");
    expect(JSON.stringify(readState())).not.toContain("loadedUser");
  });

  it("collects line comments, review summaries and conversation comments, only on pull requests", () => {
    host.lineComments = [lineComment(1, "line words", WRITTEN_AT)];
    host.conversationComments = [
      conversationComment(2, "conversation words", WRITTEN_AT),
      conversationComment(3, "issue words", WRITTEN_AT, { html_url: "https://github.com/octo/app/issues/9#issuecomment-3" }),
    ];
    host.reviewedPullRequests = [
      {
        title: "Add login",
        updatedAt: WRITTEN_AT,
        reviews: {
          nodes: [
            {
              url: "https://github.com/octo/app/pull/4#pullrequestreview-4",
              body: "summary words",
              submittedAt: WRITTEN_AT,
              author: { login: "stan", __typename: "User" },
            },
          ],
        },
      },
    ];

    tick();

    expect(collected().map((signal) => signal.text).sort()).toEqual(["conversation words", "line words", "summary words"]);
  });

  it("never shows the model, nor keeps, anything that is not plainly the user's own", () => {
    host.lineComments = [
      lineComment(1, "someone else's", WRITTEN_AT, { user: { login: "other", type: "User" } }),
      lineComment(2, "a bot's", WRITTEN_AT, { user: { login: "stan", type: "Bot" } }),
      lineComment(3, "posted by an app", WRITTEN_AT, { performed_via_github_app: { slug: "tool" } }),
      lineComment(4, "Done in abc123\n\n<!-- muggle-do:bot -->", WRITTEN_AT),
      lineComment(5, "Looks wrong\n\n🤖 _Posted by `/muggle-do` · Muggle Works_", WRITTEN_AT),
      lineComment(6, "Generated with [Claude Code](https://claude.com/claude-code)", WRITTEN_AT),
      lineComment(7, "> only a quote\n> of theirs", WRITTEN_AT),
      lineComment(8, "```ts\nconst only = code;\n```", WRITTEN_AT),
      lineComment(9, "older than the history window", "2025-10-01T00:00:00Z"),
    ];

    tick();

    expect(judgeComments).not.toHaveBeenCalled();
    expect(collected()).toEqual([]);
  });

  it("keeps a person's reply that quotes a signed comment", () => {
    host.lineComments = [lineComment(1, "> <!-- muggle-do:bot -->\n> 🤖 done\n\nno, keep the guard", WRITTEN_AT)];

    tick();

    expect(collected().map((signal) => signal.text)).toEqual(["no, keep the guard"]);
  });

  it.each([
    ["the model judges an agent wrote it", { authorship: "Agent" }],
    ["the model is unsure who wrote it", { authorship: "Unsure" }],
    ["it states no taste", { isTaste: false }],
    ["the discipline is unknown", { discipline: "General" }],
  ])("drops a comment when %s, and never judges it again", (_label, overrides) => {
    // Recent enough that the next pass lists it again.
    host.lineComments = [lineComment(1, "thanks", new Date(OPT_IN_MS - HOUR_MS).toISOString())];
    judgeComments.mockImplementation((request) => acceptAll(request).map((judgement) => ({ ...(judgement as object), ...overrides })));

    tick();
    clockMs += 7 * HOUR_MS;
    tick();

    expect(listingCalls()).toHaveLength(6);
    expect(collected()).toEqual([]);
    expect(judgeComments).toHaveBeenCalledTimes(1);
  });

  it("counts a comment muggle-do already recorded under its API URL once", () => {
    appendTasteSignal(
      { kind: TasteSignalKind.ReviewComment, text: "rename d", sourceRef: "https://api.github.com/repos/octo/app/pulls/comments/1" },
      dataDir,
    );
    host.lineComments = [lineComment(1, "rename d", WRITTEN_AT)];

    tick();

    expect(judgeComments).not.toHaveBeenCalled();
    expect(collected()).toHaveLength(1);
  });

  it("counts a collected comment muggle-do records afterwards once", () => {
    host.lineComments = [lineComment(1, "rename d", WRITTEN_AT)];
    tick();

    appendTasteSignal(
      { kind: TasteSignalKind.ReviewComment, text: "rename d", sourceRef: "https://github.com/octo/app/pull/4#discussion_r1" },
      dataDir,
    );

    expect(collected()).toHaveLength(1);
  });

  it("collects merge request notes from a self-hosted GitLab glab is signed in to", () => {
    rmSync(projectsDir, { recursive: true, force: true });
    workIn("service", "https://git.acme.test/team/platform/service.git");
    host.gitlabEvents = [
      {
        created_at: WRITTEN_AT,
        target_title: "Add queue",
        note: {
          id: 77,
          body: "name the queue after what it holds",
          system: false,
          noteable_type: "MergeRequest",
          noteable_iid: 12,
          created_at: WRITTEN_AT,
          author: { username: "stan" },
        },
      },
    ];

    tick();

    expect(collected().map((signal) => signal.sourceRef)).toEqual([
      "https://git.acme.test/team/platform/service/-/merge_requests/12#note_77",
    ]);
    expect(listingCalls()[0].args.slice(0, 3)).toEqual(["api", "--hostname", "git.acme.test"]);
    expect(listingCalls()[0].args[3]).toContain("projects/team%2Fplatform%2Fservice/events?action=commented");
  });

  it("asks only about repositories with a code host origin, from capture's run directory, reading only", () => {
    workIn("elsewhere", "https://bitbucket.test/octo/other.git");

    tick();

    expect(readState().repositories).toEqual([
      { providerKind: "github", host: "github.com", path: "octo/app", projectId: "project-1" },
    ]);
    for (const call of providerCalls()) {
      expect(call.options?.cwd).toBe(resolveCapturePaths(dataDir).runDir);
      expect(call.args).not.toContain("--method");
      expect(call.args).not.toContain("-X");
      expect(call.args.join(" ")).not.toContain("mutation");
    }
  });
});

describe("runReviewStep: passes", () => {
  it("reads the last twelve months first, then only what is new, no sooner than six hours later", () => {
    tick();

    expect(listingCalls()).toHaveLength(3);
    expect(listingCalls()[0].args[3]).toContain("sort=created&direction=desc&since=2025-12-01T09:00:00.000Z");

    clockMs += HOUR_MS;
    tick();
    expect(listingCalls()).toHaveLength(3);

    clockMs = OPT_IN_MS + 48 * HOUR_MS;
    tick();
    clockMs += 7 * HOUR_MS;
    tick();

    expect(listingCalls()).toHaveLength(9);
    expect(listingCalls()[6].args[3]).toContain("since=2026-12-02T09:00:00.000Z");
  });

  it("reads further pages over later ticks within the call limit", () => {
    host.lineComments = Array.from({ length: 850 }, (_value, index) =>
      lineComment(index + 1, "theirs", WRITTEN_AT, { user: { login: "other", type: "User" } }),
    );

    tick();
    expect(providerCalls()).toHaveLength(6);

    calls.length = 0;
    tick();

    expect(providerCalls()).toHaveLength(6);
    expect(listingCalls().map((call) => /page=(\d+)$/.exec(call.args[3])?.[1])).toEqual(["4", "5", "6", "7", "8"]);
  });

  it("judges a long page twenty comments and three calls at a time, newest first, each once", () => {
    host.lineComments = Array.from({ length: 70 }, (_value, index) => lineComment(index + 1, `note ${index + 1}`, WRITTEN_AT));

    tick();
    expect(judgeComments.mock.calls.map((call) => call[0].candidates.length)).toEqual([20, 20, 20]);

    tick();

    expect(judgeComments).toHaveBeenCalledTimes(4);
    expect(collected()).toHaveLength(70);
    expect(collected()[0].text).toBe("note 1");
  });
});

describe("runReviewStep: limits and failures", () => {
  function manyComments(): void {
    host.lineComments = Array.from({ length: 99 }, (_value, index) => lineComment(index + 1, `note ${index + 1}`, WRITTEN_AT));
  }

  it("shares the daily ceiling with chat capture", () => {
    manyComments();
    for (let spent = 0; spent < 24; spent += 1) {
      mkdirSync(resolveCapturePaths(dataDir).runDir, { recursive: true });
      recordModelCall(resolveCapturePaths(dataDir).modelCallLedgerPath, clockMs);
    }

    tick();

    expect(judgeComments).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it("stops at half the ceiling while chat capture is on", () => {
    chatPreference = PreferenceValue.Always;
    manyComments();
    mkdirSync(resolveCapturePaths(dataDir).runDir, { recursive: true });
    for (let spent = 0; spent < 11; spent += 1) recordModelCall(resolveCapturePaths(dataDir).modelCallLedgerPath, clockMs);

    tick();

    expect(judgeComments).toHaveBeenCalledTimes(1);
  });

  it("waits while the account is near a usage limit", () => {
    tick({ isUsageNearLimit: () => true });

    expect(calls).toEqual([]);
  });

  it("starts no call once the step's time is nearly spent", () => {
    manyComments();
    judgeComments.mockImplementation((request) => {
      clockMs += 110_000;
      return acceptAll(request);
    });

    tick();

    expect(judgeComments).toHaveBeenCalledTimes(1);
  });

  it("does not run while another worker holds the lock", () => {
    mkdirSync(resolveCapturePaths(dataDir).runDir, { recursive: true });
    writeFileSync(resolveCapturePaths(dataDir).lockPath, JSON.stringify({ pid: process.pid, host: hostname() }));

    tick();

    expect(calls).toEqual([]);
  });

  it("leaves a rate-limited host alone, twice as long the second time", () => {
    host.listingFailure = { exitCode: 1, stdout: "", stderr: "gh: API rate limit exceeded (HTTP 403)" };

    tick();
    expect(providerCalls()).toHaveLength(2);
    expect(readState().hostBackoffs["github.com"]).toEqual({
      retryAt: new Date(clockMs + 15 * 60_000).toISOString(),
      rateLimitCount: 1,
    });

    clockMs += 10 * 60_000;
    tick();
    expect(providerCalls()).toHaveLength(2);

    clockMs += 6 * 60_000;
    tick();
    expect(readState().hostBackoffs["github.com"]).toEqual({
      retryAt: new Date(clockMs + 30 * 60_000).toISOString(),
      rateLimitCount: 2,
    });
  });

  it("holds only the listing that failed otherwise, and retries it an hour later", () => {
    host.listingFailure = { exitCode: 1, stdout: '{"message":"Not Found"}', stderr: "" };

    tick();
    expect(listingCalls()).toHaveLength(3);
    expect(readState().hostBackoffs).toEqual({});

    tick();
    expect(listingCalls()).toHaveLength(3);

    host.listingFailure = undefined;
    host.lineComments = [lineComment(1, "rename d", WRITTEN_AT)];
    clockMs += HOUR_MS + 1;
    tick();

    expect(collected()).toHaveLength(1);
  });

  it("retries a failed model call and passes the batch over after three", () => {
    host.lineComments = [lineComment(1, "rename d", WRITTEN_AT)];
    judgeComments.mockReturnValue(undefined);

    for (let attempt = 0; attempt < 6; attempt += 1) tick();

    expect(judgeComments).toHaveBeenCalledTimes(3);
    expect(collected()).toEqual([]);
  });
});
