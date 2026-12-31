import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { TASTE_SECTION_CHARACTER_BUDGET } from "../shared/taste-profile/constants.js";
import { countSectionCharacters } from "../shared/taste-profile/taste-profile-budget.js";
import { readLocalTasteProfile, setLocalTasteProfileSections } from "../shared/taste-profile/taste-profile-service.js";
import { findShrunkTasteSections } from "../shared/taste-profile/taste-profile-shrink-guard.js";
import { getTasteProfilePath, getTasteSignalJournalPath } from "../shared/taste-profile/taste-paths.js";
import { listTasteSignals } from "../shared/taste-profile/taste-signal-journal.js";
import { resolveTasteSubject, toLegacyTasteSubject } from "../shared/taste-profile/taste-subject.js";
import {
  TasteAllowance,
  TasteCategory,
  TasteDiscipline,
  TasteLegacySubject,
  TasteSignalKind,
  TasteSubject,
  type ITasteJoinedPreference,
  type ITasteUploadedPreference,
} from "../shared/taste-profile/types.js";

let dataDir: string;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "taste-writing-"));
});

afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function buildPreference(statement: string, overrides: Partial<ITasteJoinedPreference> = {}): ITasteJoinedPreference {
  return {
    statement: statement,
    appliesWhen: "design docs",
    subject: TasteSubject.Text,
    evidence: [{ kind: TasteSignalKind.ReviewComment, excerpt: "lead with the problem", recordedAt: "2026-12-01T00:00:00.000Z" }],
    category: TasteCategory.Copy,
    discipline: TasteDiscipline.General,
    signalCount: 4,
    lastSeenAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function writeUserSection(preferences: ITasteJoinedPreference[]): void {
  setLocalTasteProfileSections({ userSection: { preferences: preferences, distilledAt: "2026-12-02T00:00:00.000Z" } }, dataDir);
}

describe("the Text subject", () => {
  it("reads the former Writing as Text and leaves other subjects alone", () => {
    expect(resolveTasteSubject(TasteLegacySubject.Writing)).toBe(TasteSubject.Text);
    expect(resolveTasteSubject(TasteSubject.Product)).toBe(TasteSubject.Product);
    expect(resolveTasteSubject(undefined)).toBeUndefined();
    expect(toLegacyTasteSubject(TasteSubject.Text)).toBe(TasteLegacySubject.Writing);
    expect(toLegacyTasteSubject(TasteSubject.WayOfWorking)).toBe(TasteSubject.WayOfWorking);
  });

  it("reads a row stored with the former subject as Text, and the next write moves no updatedAt", () => {
    writeUserSection([buildPreference("problem before details")]);
    const profilePath = getTasteProfilePath(dataDir);
    const storedFile = JSON.parse(fs.readFileSync(profilePath, "utf-8"));
    storedFile.userSection.preferences[0].subject = TasteLegacySubject.Writing;
    fs.writeFileSync(profilePath, JSON.stringify(storedFile));

    const storedRow = readLocalTasteProfile(dataDir).userSection?.preferences[0];
    expect(storedRow?.subject).toBe(TasteSubject.Text);

    writeUserSection([buildPreference("problem before details", { id: storedRow?.id })]);
    const rewrittenRow = readLocalTasteProfile(dataDir).userSection?.preferences[0];
    expect(rewrittenRow?.subject).toBe(TasteSubject.Text);
    expect(rewrittenRow?.updatedAt).toBe(storedRow?.updatedAt);
  });

  it("reads a journaled signal's former subject as Text", () => {
    fs.mkdirSync(path.dirname(getTasteSignalJournalPath(dataDir)), { recursive: true });
    fs.writeFileSync(
      getTasteSignalJournalPath(dataDir),
      `${JSON.stringify({ kind: TasteSignalKind.ChatChoice, text: "shorter headings", subject: "Writing", recordedAt: "2026-12-01T00:00:00.000Z" })}\n`,
    );

    expect(listTasteSignals({}, dataDir)[0].subject).toBe(TasteSubject.Text);
  });
});

describe("the Writing discipline", () => {
  it("re-files a row into Writing keeping its identity, support and creation time, and moves its updatedAt", () => {
    writeUserSection([buildPreference("problem before details")]);
    const profilePath = getTasteProfilePath(dataDir);
    const storedFile = JSON.parse(fs.readFileSync(profilePath, "utf-8"));
    storedFile.userSection.preferences[0].firstSeenAt = "2026-01-01T00:00:00.000Z";
    storedFile.userSection.preferences[0].updatedAt = "2026-01-01T00:00:00.000Z";
    fs.writeFileSync(profilePath, JSON.stringify(storedFile));
    const generalRow = readLocalTasteProfile(dataDir).userSection?.preferences[0];

    setLocalTasteProfileSections(
      {
        userSection: {
          preferences: [buildPreference("problem before details", { id: generalRow?.id, discipline: TasteDiscipline.Writing })],
          distilledAt: "2026-12-03T00:00:00.000Z",
        },
      },
      dataDir,
    );
    const writingRow = readLocalTasteProfile(dataDir).userSection?.preferences[0];

    expect(writingRow?.discipline).toBe(TasteDiscipline.Writing);
    expect(writingRow?.id).toBe(generalRow?.id);
    expect(writingRow?.signalCount).toBe(generalRow?.signalCount);
    expect(writingRow?.firstSeenAt).toBe("2026-01-01T00:00:00.000Z");
    expect(Date.parse(writingRow?.updatedAt ?? "")).toBeGreaterThan(Date.parse("2026-01-01T00:00:00.000Z"));
  });

  it("counts Writing rows against the allowance shared with every discipline but Code", () => {
    const characterCounts = countSectionCharacters({
      preferences: [
        buildPreference("problem before details", { discipline: TasteDiscipline.Writing }),
        buildPreference("types: own file", { discipline: TasteDiscipline.Code }),
      ],
      distilledAt: "2026-12-02T00:00:00.000Z",
    });

    expect(characterCounts[TasteAllowance.OtherDisciplines]).toBe("problem before details".length + "design docs".length);
    expect(characterCounts[TasteAllowance.Code]).toBe("types: own file".length + "design docs".length);
    expect(characterCounts[TasteAllowance.OtherDisciplines]).toBeLessThan(TASTE_SECTION_CHARACTER_BUDGET);
  });

  it("never counts a row re-filed into Writing as dropped by the upload shrink guard", () => {
    const toUploaded = (discipline: TasteDiscipline): ITasteUploadedPreference => {
      const { context: _context, ...uploadedFields } = buildPreference("problem before details", {
        id: "tp_00000000000a",
        discipline: discipline,
      });
      return uploadedFields;
    };
    const serverProfile = {
      userSection: { preferences: [toUploaded(TasteDiscipline.General)], distilledAt: "2026-12-02T00:00:00.000Z" },
      projectSections: {},
    };
    const sentProfile = {
      userSection: { preferences: [toUploaded(TasteDiscipline.Writing)], distilledAt: "2026-12-03T00:00:00.000Z" },
      projectSections: {},
    };

    expect(findShrunkTasteSections(sentProfile, serverProfile)).toEqual([]);
  });
});
