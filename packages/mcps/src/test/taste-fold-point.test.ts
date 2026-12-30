/** Tests for fold points: the new-only read, how a write advances each section's fold point, and what clears them. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { advanceTasteFoldPoints, listNewTasteSignals, resolveTasteFoldPoints } from "../shared/taste-profile/taste-fold-point.js";
import { readTasteFoldState } from "../shared/taste-profile/taste-fold-state-store.js";
import { getTasteFoldStatePath } from "../shared/taste-profile/taste-paths.js";
import {
  clearLocalTasteProfile,
  listNewLocalTasteSignals,
  setLocalTasteProfileSections,
} from "../shared/taste-profile/taste-profile-service.js";
import { writeTasteProfileSections } from "../shared/taste-profile/taste-profile-store.js";
import { appendTasteSignal } from "../shared/taste-profile/taste-signal-journal.js";
import {
  TasteCategory,
  TasteDiscipline,
  TastePolarity,
  TasteSignalKind,
  TasteSubject,
  type ITasteSignal,
  type ITasteSignalRef,
  type ITasteWrittenPreference,
} from "../shared/taste-profile/types.js";

const RECORDED_AT = "2026-11-01T00:00:00.000Z";
const FOLD_POINT = "2026-12-10T00:00:00.000Z";
const BEFORE_FOLD_POINT = "2026-12-09T00:00:00.000Z";
const AFTER_FOLD_POINT = "2026-12-11T00:00:00.000Z";

function buildSignal(signalId: string, journaledAt: string, overrides: Partial<ITasteSignal> = {}): ITasteSignal {
  return {
    id: signalId,
    kind: TasteSignalKind.ReviewComment,
    text: "fixture signal",
    recordedAt: RECORDED_AT,
    journaledAt: journaledAt,
    ...overrides,
  };
}

function listIds(signals: readonly ITasteSignal[]): (string | undefined)[] {
  return signals.map((signal) => signal.id);
}

describe("resolveTasteFoldPoints", () => {
  const storedProfile = {
    userSection: { preferences: [], distilledAt: FOLD_POINT },
    projectSections: { p1: { preferences: [], distilledAt: AFTER_FOLD_POINT } },
  };

  it("starts each stored section at its distilled time until a write records fold points", () => {
    expect(resolveTasteFoldPoints(undefined, storedProfile)).toEqual({ user: FOLD_POINT, p1: AFTER_FOLD_POINT });
  });

  it("reads only the recorded fold points once a write has recorded any, so a section without one starts at the beginning", () => {
    expect(resolveTasteFoldPoints({ foldPoints: { user: BEFORE_FOLD_POINT } }, storedProfile)).toEqual({ user: BEFORE_FOLD_POINT });
  });
});

describe("listNewTasteSignals", () => {
  it("returns the signals arrived after their section's fold point that no preference references", () => {
    const journaledSignals = [
      buildSignal("ts_000000000001", BEFORE_FOLD_POINT),
      buildSignal("ts_000000000002", AFTER_FOLD_POINT),
      buildSignal("ts_000000000003", AFTER_FOLD_POINT),
      buildSignal("ts_000000000004", BEFORE_FOLD_POINT, { projectId: "p1" }),
      buildSignal("ts_000000000005", BEFORE_FOLD_POINT, { recordedAt: BEFORE_FOLD_POINT, journaledAt: undefined }),
      buildSignal("ts_000000000006", BEFORE_FOLD_POINT, { recordedAt: AFTER_FOLD_POINT, journaledAt: undefined }),
    ];

    const newSignals = listNewTasteSignals(journaledSignals, { user: FOLD_POINT }, new Set(["ts_000000000003"]), true);

    expect(listIds(newSignals)).toEqual(["ts_000000000002", "ts_000000000004", "ts_000000000006"]);
  });

  it("returns an unreferenced chat signal whatever its arrival while no preference is chat-backed", () => {
    const journaledSignals = [
      buildSignal("ts_0000000000c1", BEFORE_FOLD_POINT, { kind: TasteSignalKind.ChatChoice, polarity: TastePolarity.Rejected }),
      buildSignal("ts_0000000000c2", BEFORE_FOLD_POINT, { kind: TasteSignalKind.ChatChoice, polarity: TastePolarity.Preferred }),
    ];
    const referencedKeys = new Set(["ts_0000000000c2"]);

    expect(listIds(listNewTasteSignals(journaledSignals, { user: FOLD_POINT }, referencedKeys, false))).toEqual(["ts_0000000000c1"]);
    expect(listNewTasteSignals(journaledSignals, { user: FOLD_POINT }, referencedKeys, true)).toEqual([]);
  });
});

describe("advanceTasteFoldPoints", () => {
  const firstArrival = "2026-12-11T00:00:00.000Z";
  const secondArrival = "2026-12-12T00:00:00.000Z";
  const thirdArrival = "2026-12-13T00:00:00.000Z";

  it("moves through the longest run the write accounted for, in arrival order, and stops at the first it did not", () => {
    const newSignals = [
      buildSignal("ts_000000000003", thirdArrival),
      buildSignal("ts_000000000001", firstArrival),
      buildSignal("ts_000000000002", secondArrival),
    ];

    expect(advanceTasteFoldPoints(newSignals, { user: FOLD_POINT }, new Set(["ts_000000000001", "ts_000000000003"]))).toEqual({
      user: firstArrival,
    });
    expect(advanceTasteFoldPoints(newSignals, { user: FOLD_POINT }, new Set(["ts_000000000002"]))).toEqual({ user: FOLD_POINT });
  });

  it("moves signals that arrived in the same instant together or not at all", () => {
    const newSignals = [
      buildSignal("ts_000000000001", firstArrival),
      buildSignal("ts_000000000002", secondArrival),
      buildSignal("ts_000000000003", secondArrival),
    ];

    expect(advanceTasteFoldPoints(newSignals, {}, new Set(["ts_000000000001", "ts_000000000002"]))).toEqual({ user: firstArrival });
    expect(advanceTasteFoldPoints(newSignals, {}, new Set(["ts_000000000001", "ts_000000000002", "ts_000000000003"]))).toEqual({
      user: secondArrival,
    });
  });

  it("advances each section on its own, a project without a section included", () => {
    const newSignals = [
      buildSignal("ts_000000000001", firstArrival),
      buildSignal("ts_000000000002", secondArrival, { projectId: "p1" }),
      buildSignal("ts_000000000003", thirdArrival, { projectId: "p2" }),
    ];

    expect(advanceTasteFoldPoints(newSignals, { user: FOLD_POINT }, new Set(["ts_000000000002"]))).toEqual({
      user: FOLD_POINT,
      p1: secondArrival,
    });
  });

  it("moves nothing for a chat signal new only because no preference is chat-backed", () => {
    const lateChatSignal = buildSignal("ts_0000000000c1", BEFORE_FOLD_POINT, { kind: TasteSignalKind.ChatChoice });

    expect(advanceTasteFoldPoints([lateChatSignal], { user: FOLD_POINT }, new Set(["ts_0000000000c1"]))).toEqual({ user: FOLD_POINT });
  });
});

describe("fold points on a write", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "taste-fold-point-"));
    vi.useFakeTimers({ toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  function journalAt(arrivalTime: string, projectId?: string): ITasteSignal {
    vi.setSystemTime(new Date(arrivalTime));
    return appendTasteSignal(
      { kind: TasteSignalKind.ReviewComment, text: "fixture signal", recordedAt: RECORDED_AT, ...(projectId === undefined ? {} : { projectId: projectId }) },
      dataDir,
    );
  }

  function toSignalRef(signal: ITasteSignal): ITasteSignalRef {
    return { kind: signal.kind, recordedAt: signal.recordedAt, signalId: signal.id };
  }

  function citing(statement: string, citedSignals: readonly ITasteSignal[]): ITasteWrittenPreference {
    return {
      subject: TasteSubject.Product,
      statement: statement,
      appliesWhen: "dialog footers",
      evidence: [{ kind: TasteSignalKind.ReviewComment, excerpt: "fixture excerpt", recordedAt: RECORDED_AT }],
      signalRefs: citedSignals.map(toSignalRef),
      category: TasteCategory.VisualDesign,
      discipline: TasteDiscipline.WebUi,
    };
  }

  function writeAt(writtenAt: string, writeAction: () => void): void {
    vi.setSystemTime(new Date(writtenAt));
    writeAction();
  }

  it("advances past the signals referenced and set aside, keeps a later arrival new, and stamps distilledAt with the write", () => {
    const citedSignal = journalAt("2026-12-20T09:00:00.000Z");
    const setAsideSignal = journalAt("2026-12-20T10:00:00.000Z");
    expect(listIds(listNewLocalTasteSignals({}, dataDir))).toEqual([citedSignal.id, setAsideSignal.id]);
    const lateSignal = journalAt("2026-12-20T11:00:00.000Z");

    writeAt("2026-12-20T12:00:00.000Z", () =>
      setLocalTasteProfileSections(
        { userSection: { preferences: [citing("save: bottom-right", [citedSignal])] }, setAsideSignals: [toSignalRef(setAsideSignal)] },
        dataDir,
      ),
    );

    expect(readTasteFoldState(dataDir)?.foldPoints).toEqual({ user: setAsideSignal.journaledAt });
    expect(listIds(listNewLocalTasteSignals({}, dataDir))).toEqual([lateSignal.id]);
    const writtenProfile = JSON.parse(fs.readFileSync(path.join(dataDir, "taste", "profile.json"), "utf-8"));
    expect(writtenProfile.userSection.distilledAt).toBe("2026-12-20T12:00:00.000Z");
  });

  it("holds the fold point at a signal the build skipped, so the next build reads it again", () => {
    const skippedSignal = journalAt("2026-12-20T09:00:00.000Z");
    const citedSignal = journalAt("2026-12-20T10:00:00.000Z");

    writeAt("2026-12-20T12:00:00.000Z", () =>
      setLocalTasteProfileSections({ userSection: { preferences: [citing("save: bottom-right", [citedSignal])] } }, dataDir),
    );

    expect(readTasteFoldState(dataDir)?.foldPoints).toEqual({});
    expect(listIds(listNewLocalTasteSignals({}, dataDir))).toEqual([skippedSignal.id]);
  });

  it("starts from each stored section's distilled time before any write recorded fold points", () => {
    journalAt("2026-12-09T09:00:00.000Z");
    const laterSignal = journalAt("2026-12-11T09:00:00.000Z");
    writeTasteProfileSections({ userSection: { preferences: [], distilledAt: FOLD_POINT } }, dataDir, FOLD_POINT);

    expect(fs.existsSync(getTasteFoldStatePath(dataDir))).toBe(false);
    expect(listIds(listNewLocalTasteSignals({}, dataDir))).toEqual([laterSignal.id]);
  });

  it("clears a project's fold point with its section, and every fold point with the profile", () => {
    const userSignal = journalAt("2026-12-20T09:00:00.000Z");
    const projectSignal = journalAt("2026-12-20T10:00:00.000Z", "p1");
    writeAt("2026-12-20T12:00:00.000Z", () =>
      setLocalTasteProfileSections(
        {
          userSection: { preferences: [citing("save: bottom-right", [userSignal])] },
          projectSections: { p1: { preferences: [citing("cancel: left of save", [projectSignal])] } },
        },
        dataDir,
      ),
    );
    expect(readTasteFoldState(dataDir)?.foldPoints).toEqual({ user: userSignal.journaledAt, p1: projectSignal.journaledAt });

    clearLocalTasteProfile("p1", dataDir);

    expect(readTasteFoldState(dataDir)?.foldPoints).toEqual({ user: userSignal.journaledAt });
    expect(listIds(listNewLocalTasteSignals({}, dataDir))).toEqual([projectSignal.id]);

    clearLocalTasteProfile(undefined, dataDir);

    expect(fs.existsSync(getTasteFoldStatePath(dataDir))).toBe(false);
    expect(listIds(listNewLocalTasteSignals({}, dataDir))).toEqual([userSignal.id, projectSignal.id]);
  });
});
