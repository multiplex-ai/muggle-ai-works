/** Tests for the append-only taste signal journal. */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { getTasteSignalJournalPath } from "../shared/taste-profile/taste-paths.js";
import { reviewCommentKeyOf } from "../shared/taste-profile/taste-review-comment-key.js";
import {
  appendTasteSignal,
  deleteTasteSignalsOfKind,
  listTasteSignals,
  resolveTasteSignalArrivalAt,
  resolveTasteSignalRefs,
} from "../shared/taste-profile/taste-signal-journal.js";
import { TasteDiscipline, TastePolarity, TasteSignalKind, TasteSubject } from "../shared/taste-profile/types.js";
import { TASTE_APPENDABLE_SIGNAL_KINDS } from "../shared/taste-profile/constants.js";

const TASTE_SIGNAL_ID_PATTERN = /^ts_[0-9a-f]{12}$/;
import {
  TasteEvidenceSchema,
  TasteSignalAppendInputSchema,
  TasteSignalClearInputSchema,
  TasteSignalListInputSchema,
} from "../mcp/local/contracts/taste-profile-schemas.js";

let dataDir: string;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "taste-journal-"));
});

afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("taste signal journal", () => {
  it("lives at taste/signals.jsonl under the Muggle home directory", () => {
    expect(getTasteSignalJournalPath(dataDir)).toBe(path.join(dataDir, "taste", "signals.jsonl"));
  });

  it("returns no signals before the first append", () => {
    expect(listTasteSignals({}, dataDir)).toEqual([]);
  });

  it("appends one JSON line per signal and stamps recordedAt", () => {
    const appendedSignal = appendTasteSignal(
      { kind: TasteSignalKind.ReviewComment, text: "Use sentence case for buttons", classification: "actionable" },
      dataDir,
    );
    appendTasteSignal({ kind: TasteSignalKind.E2eFeedback, text: "Wrong button", projectId: "p1" }, dataDir);

    const journalLines = fs.readFileSync(getTasteSignalJournalPath(dataDir), "utf-8").trim().split("\n");
    expect(journalLines).toHaveLength(2);
    expect(JSON.parse(journalLines[0])).toEqual(appendedSignal);
    expect(Number.isNaN(Date.parse(appendedSignal.recordedAt))).toBe(false);
  });

  it("never rewrites earlier lines", () => {
    appendTasteSignal({ kind: TasteSignalKind.ApprovedRequest, text: "first" }, dataDir);
    const firstContent = fs.readFileSync(getTasteSignalJournalPath(dataDir), "utf-8");
    appendTasteSignal({ kind: TasteSignalKind.ApprovedRequest, text: "second" }, dataDir);

    expect(fs.readFileSync(getTasteSignalJournalPath(dataDir), "utf-8").startsWith(firstContent)).toBe(true);
  });

  it("filters by project and kind and keeps the newest N", () => {
    appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "a", projectId: "p1" }, dataDir);
    appendTasteSignal({ kind: TasteSignalKind.E2eFeedback, text: "b", projectId: "p1" }, dataDir);
    appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "c", projectId: "p2" }, dataDir);
    appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "d", projectId: "p1" }, dataDir);

    expect(listTasteSignals({ projectId: "p1" }, dataDir).map((signal) => signal.text)).toEqual(["a", "b", "d"]);
    expect(listTasteSignals({ kind: TasteSignalKind.ReviewComment }, dataDir).map((signal) => signal.text)).toEqual([
      "a",
      "c",
      "d",
    ]);
    expect(listTasteSignals({ limit: 2 }, dataDir).map((signal) => signal.text)).toEqual(["c", "d"]);
  });

  it("skips torn and unknown lines instead of failing", () => {
    appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "kept" }, dataDir);
    fs.appendFileSync(getTasteSignalJournalPath(dataDir), '{"kind":"ReviewComm\n{"kind":"Unknown","text":"x","recordedAt":"t"}\n');

    expect(listTasteSignals({}, dataDir).map((signal) => signal.text)).toEqual(["kept"]);
  });

  it("reads a signal recorded without a discipline as WebUi and keeps a named one", () => {
    appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "legacy" }, dataDir);
    appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "app", discipline: TasteDiscipline.MobileApp }, dataDir);

    expect(listTasteSignals({}, dataDir).map((signal) => signal.discipline)).toEqual([
      TasteDiscipline.WebUi,
      TasteDiscipline.MobileApp,
    ]);
  });

  it("accepts an optional known discipline on append and rejects an unknown one", () => {
    expect(TasteSignalAppendInputSchema.safeParse({ kind: "ReviewComment", text: "ok", discipline: "WebUi" }).success).toBe(true);
    expect(TasteSignalAppendInputSchema.safeParse({ kind: "ReviewComment", text: "ok", discipline: "Pottery" }).success).toBe(false);
  });

  it("rejects an append with an unknown kind or empty text", () => {
    expect(TasteSignalAppendInputSchema.safeParse({ kind: "Chat", text: "x" }).success).toBe(false);
    expect(TasteSignalAppendInputSchema.safeParse({ kind: "ReviewComment", text: "  " }).success).toBe(false);
    expect(TasteSignalAppendInputSchema.safeParse({ kind: "ReviewComment", text: "ok" }).success).toBe(true);
  });
});

describe("arrival times", () => {
  it("stamps each signal's arrival from the journal's clock, whatever time the signal carries or the caller sends", () => {
    const appendStartedAt = Date.now();
    const callerSentInput = {
      kind: TasteSignalKind.ReviewComment,
      text: "collected late",
      recordedAt: "2026-11-01T00:00:00.000Z",
      journaledAt: "2020-01-01T00:00:00.000Z",
    };

    const appendedSignal = appendTasteSignal(callerSentInput, dataDir);

    expect(appendedSignal.recordedAt).toBe("2026-11-01T00:00:00.000Z");
    expect(Date.parse(appendedSignal.journaledAt as string)).toBeGreaterThanOrEqual(appendStartedAt);
    expect(listTasteSignals({}, dataDir)[0].journaledAt).toBe(appendedSignal.journaledAt);
  });

  it("lets a read ask for new signals only, and keeps an arrival time a caller sends out of the append input", () => {
    expect(TasteSignalListInputSchema.parse({ isNewOnly: true, limit: 40, offset: 0 })).toEqual({ isNewOnly: true, limit: 40, offset: 0 });
    expect(
      TasteSignalAppendInputSchema.parse({ kind: TasteSignalKind.ReviewComment, text: "x", journaledAt: "2020-01-01T00:00:00.000Z" }),
    ).not.toHaveProperty("journaledAt");
  });

  it("reads a signal journaled before arrival times existed as arriving at its recorded time", () => {
    expect(resolveTasteSignalArrivalAt({ recordedAt: "2026-11-01T00:00:00.000Z" })).toBe("2026-11-01T00:00:00.000Z");
    expect(
      resolveTasteSignalArrivalAt({ recordedAt: "2026-11-01T00:00:00.000Z", journaledAt: "2026-12-20T00:00:00.000Z" }),
    ).toBe("2026-12-20T00:00:00.000Z");
  });
});

describe("chat choice signals", () => {
  const chatChoiceInput = {
    kind: TasteSignalKind.ChatChoice,
    text: "that headline is crap",
    polarity: TastePolarity.Rejected,
    subject: TasteSubject.Writing,
    decided: "Rejected the hero headline",
    rejectedSample: "Ship Faster Than Ever!!!",
    discipline: TasteDiscipline.WebUi,
    recordedAt: "2026-11-30T08:15:00.000Z",
  };

  it("keeps the polarity, subject, decision, rejected sample and the given time", () => {
    appendTasteSignal(chatChoiceInput, dataDir);

    expect(listTasteSignals({ kind: TasteSignalKind.ChatChoice }, dataDir)).toEqual([
      { ...chatChoiceInput, id: expect.stringMatching(TASTE_SIGNAL_ID_PATTERN), journaledAt: expect.any(String) },
    ]);
  });

  it("deletes every signal of one kind and keeps the others", () => {
    appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "kept review" }, dataDir);
    appendTasteSignal(chatChoiceInput, dataDir);
    appendTasteSignal(chatChoiceInput, dataDir);
    appendTasteSignal({ kind: TasteSignalKind.E2eFeedback, text: "kept feedback" }, dataDir);

    expect(deleteTasteSignalsOfKind(TasteSignalKind.ChatChoice, dataDir)).toBe(2);
    expect(listTasteSignals({}, dataDir).map((signal) => signal.text)).toEqual(["kept review", "kept feedback"]);
    expect(fs.readdirSync(path.dirname(getTasteSignalJournalPath(dataDir)))).toEqual(["signals.jsonl"]);
  });

  it("keeps lines that do not parse when deleting", () => {
    appendTasteSignal(chatChoiceInput, dataDir);
    fs.appendFileSync(getTasteSignalJournalPath(dataDir), '{"kind":"ChatCho\n');

    expect(deleteTasteSignalsOfKind(TasteSignalKind.ChatChoice, dataDir)).toBe(1);
    expect(fs.readFileSync(getTasteSignalJournalPath(dataDir), "utf-8")).toBe('{"kind":"ChatCho\n');
  });

  it("deletes nothing, and creates nothing, when there is no journal", () => {
    expect(deleteTasteSignalsOfKind(TasteSignalKind.ChatChoice, dataDir)).toBe(0);
    expect(fs.existsSync(getTasteSignalJournalPath(dataDir))).toBe(false);
  });

  it("is listable and usable as evidence, but appended only by chat capture", () => {
    expect(TasteSignalListInputSchema.safeParse({ kind: "ChatChoice" }).success).toBe(true);
    expect(TasteSignalAppendInputSchema.safeParse({ kind: "ChatChoice", text: "x" }).success).toBe(false);
    const evidence = { excerpt: "x", recordedAt: "2026-11-30T08:15:00.000Z" };
    expect(TasteEvidenceSchema.safeParse({ ...evidence, kind: "ChatChoice" }).success).toBe(true);
    expect(TasteEvidenceSchema.safeParse({ ...evidence, kind: "ReviewComment" }).success).toBe(true);
  });

  it("can be cleared through the tools, as only captured kinds can", () => {
    expect(TasteSignalClearInputSchema.safeParse({ kind: "ChatChoice" }).success).toBe(true);
    expect(TasteSignalClearInputSchema.safeParse({ kind: "E2eFeedback" }).success).toBe(false);
    expect(TasteSignalClearInputSchema.safeParse({}).success).toBe(false);
  });

  it("lists the three kinds a flow appends", () => {
    expect([...TASTE_APPENDABLE_SIGNAL_KINDS]).toEqual(["ReviewComment", "E2eFeedback", "ApprovedRequest"]);
  });
});

describe("review comments in the journal", () => {
  it.each([
    ["https://github.com/o/r/pull/4#discussion_r12", "line:12"],
    ["https://api.github.com/repos/o/r/pulls/comments/12", "line:12"],
    ["https://github.com/o/r/pull/4#issuecomment-13", "conversation:13"],
    ["https://api.github.com/repos/o/r/issues/comments/13", "conversation:13"],
    ["https://github.com/o/r/pull/4#pullrequestreview-14", "review:14"],
    ["https://gitlab.com/g/p/-/merge_requests/4#note_15", "note:15"],
    ["https://github.com/o/r/pull/4", undefined],
  ])("names the comment of %s", (sourceRef, commentKey) => {
    expect(reviewCommentKeyOf(sourceRef)).toBe(commentKey);
  });

  it("appends a comment once, while signals naming only a PR are all kept", () => {
    const commentUrl = "https://github.com/o/r/pull/4#discussion_r12";
    appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "first", sourceRef: commentUrl }, dataDir);
    appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "again", sourceRef: commentUrl }, dataDir);
    appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "one", sourceRef: "https://github.com/o/r/pull/4" }, dataDir);
    appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "two", sourceRef: "https://github.com/o/r/pull/4" }, dataDir);

    expect(listTasteSignals({}, dataDir).map((signal) => signal.text)).toEqual(["first", "one", "two"]);
  });

  it("deletes only the collected ones", () => {
    appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "cycle" }, dataDir);
    appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "collected", isCollected: true }, dataDir);

    expect(deleteTasteSignalsOfKind(TasteSignalKind.ReviewComment, dataDir)).toBe(1);
    expect(listTasteSignals({}, dataDir).map((signal) => signal.text)).toEqual(["cycle"]);
  });
});

describe("paging through the journal", () => {
  it("reads batches newest first by recorded time, whatever order they were appended in", () => {
    for (const day of ["05", "04", "03", "02", "01", "06"]) {
      appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: day, recordedAt: `2026-11-${day}T00:00:00Z` }, dataDir);
    }
    const batch = (offset: number) => listTasteSignals({ limit: 4, offset: offset }, dataDir).map((signal) => signal.text);

    expect(batch(0)).toEqual(["03", "04", "05", "06"]);
    expect(batch(4)).toEqual(["01", "02"]);
    expect(batch(8)).toEqual([]);
  });
});

describe("signal ids and references", () => {
  let referenceDataDir: string;

  beforeEach(() => {
    referenceDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "taste-signal-refs-"));
  });

  afterEach(() => {
    fs.rmSync(referenceDataDir, { recursive: true, force: true });
  });

  it("stamps a distinct id on each new signal and keeps one the caller gives", () => {
    const firstSignal = appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "one" }, referenceDataDir);
    const secondSignal = appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "two" }, referenceDataDir);
    const givenSignal = appendTasteSignal({ id: "ts_000000000001", kind: TasteSignalKind.E2eFeedback, text: "three" }, referenceDataDir);

    expect(firstSignal.id).toMatch(TASTE_SIGNAL_ID_PATTERN);
    expect(secondSignal.id).not.toBe(firstSignal.id);
    expect(givenSignal.id).toBe("ts_000000000001");
  });

  it("resolves a reference by id, an older signal by kind and time, and marks one no longer journaled", () => {
    const stampedSignal = appendTasteSignal(
      { kind: TasteSignalKind.ReviewComment, text: "stamped", recordedAt: "2026-12-01T10:00:00.000Z" },
      referenceDataDir,
    );
    fs.appendFileSync(
      getTasteSignalJournalPath(referenceDataDir),
      `${JSON.stringify({ kind: TasteSignalKind.E2eFeedback, text: "older", recordedAt: "2026-11-01T10:00:00.000Z" })}\n`,
    );

    const resolvedSignals = resolveTasteSignalRefs(
      [
        { kind: TasteSignalKind.ReviewComment, recordedAt: "2026-12-01T10:00:00.000Z", signalId: stampedSignal.id },
        { kind: TasteSignalKind.E2eFeedback, recordedAt: "2026-11-01T10:00:00Z" },
        { kind: TasteSignalKind.ReviewComment, recordedAt: "2026-10-01T10:00:00.000Z" },
      ],
      referenceDataDir,
    );

    expect(resolvedSignals.map((resolvedSignal) => resolvedSignal.signal?.text ?? null)).toEqual(["stamped", "older", null]);
  });
});
