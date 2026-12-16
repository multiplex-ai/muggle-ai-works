/** Regression: a rebuild that sees only part of a preference's supporting signals never loses what was learned. */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { readLocalJoinedTasteProfile, setLocalTasteProfileSections } from "../shared/taste-profile/taste-profile-service.js";
import {
  TasteCategory,
  TasteDiscipline,
  TasteSignalKind,
  type ITasteEvidence,
  type ITasteJoinedPreference,
} from "../shared/taste-profile/types.js";

const LEARNED_PREFERENCE_ID = "tp_0123456789ab";

function buildEvidence(excerpt: string, recordedAt: string): ITasteEvidence {
  return { kind: TasteSignalKind.ReviewComment, excerpt: excerpt, recordedAt: recordedAt };
}

const LEARNED_EVIDENCE = [
  buildEvidence("keep types in types.ts", "2026-12-09T00:00:00.000Z"),
  buildEvidence("types never live in a logic file", "2026-12-05T00:00:00.000Z"),
  buildEvidence("move this interface out", "2026-12-01T00:00:00.000Z"),
];

function buildLearnedPreference(): ITasteJoinedPreference {
  return {
    id: LEARNED_PREFERENCE_ID,
    statement: "Keep exported types in their own types file",
    appliesWhen: "Adding an exported interface or enum",
    evidence: LEARNED_EVIDENCE,
    category: TasteCategory.Naming,
    discipline: TasteDiscipline.Code,
    signalCount: 9,
    lastSeenAt: "2026-12-09T00:00:00.000Z",
  };
}

function buildOtherPreference(): ITasteJoinedPreference {
  return {
    statement: "Primary actions sit bottom-right",
    appliesWhen: "Dialog footers",
    evidence: [buildEvidence("put save on the right", "2026-12-12T00:00:00.000Z")],
    category: TasteCategory.VisualDesign,
    discipline: TasteDiscipline.WebUi,
    signalCount: 1,
    lastSeenAt: "2026-12-12T00:00:00.000Z",
  };
}

let dataDir: string;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "taste-rebuild-"));
  setLocalTasteProfileSections(
    { userSection: { preferences: [buildLearnedPreference()], distilledAt: "2026-12-10T00:00:00.000Z" } },
    dataDir,
  );
});

afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function findLearnedPreference(): ITasteJoinedPreference | undefined {
  return readLocalJoinedTasteProfile(dataDir).userSection?.preferences.find(
    (preference) => preference.id === LEARNED_PREFERENCE_ID,
  );
}

describe("rebuild from a journal holding only part of a preference's support", () => {
  it("keeps the preference's prior signal count and evidence when the rebuild counted fewer signals", () => {
    const partiallySupported: ITasteJoinedPreference = {
      ...buildLearnedPreference(),
      evidence: [LEARNED_EVIDENCE[0]],
      signalCount: 1,
    };

    setLocalTasteProfileSections(
      { userSection: { preferences: [partiallySupported, buildOtherPreference()], distilledAt: "2026-12-14T00:00:00.000Z" } },
      dataDir,
    );

    const keptPreference = findLearnedPreference();
    expect(keptPreference?.signalCount).toBe(9);
    expect(keptPreference?.evidence).toEqual(LEARNED_EVIDENCE);
  });

  it("keeps the preference when the rebuild saw none of its signals", () => {
    setLocalTasteProfileSections(
      { userSection: { preferences: [buildOtherPreference()], distilledAt: "2026-12-14T00:00:00.000Z" } },
      dataDir,
    );

    const keptPreference = findLearnedPreference();
    expect(keptPreference?.signalCount).toBe(9);
    expect(keptPreference?.evidence).toEqual(LEARNED_EVIDENCE);
    expect(readLocalJoinedTasteProfile(dataDir).userSection?.preferences).toHaveLength(2);
  });
});
