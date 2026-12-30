/** Tests for the readable taste profile rendering. */

import { describe, expect, it } from "vitest";

import { renderTasteProfileView } from "../shared/taste-profile/taste-profile-view-renderer.js";
import {
  TasteCategory,
  TasteDiscipline,
  TasteSectionUploadStatus,
  TasteSignalKind,
  TasteTimeSource,
  type ITasteJoinedPreference,
  type ITasteSection,
} from "../shared/taste-profile/types.js";

function buildPreference(statement: string, discipline: TasteDiscipline): ITasteJoinedPreference {
  return {
    statement: statement,
    appliesWhen: "Dashboard toolbar",
    evidence: [
      {
        kind: TasteSignalKind.ReviewComment,
        excerpt: "move it to the right",
        sourceRef: "https://github.com/acme/app/pull/1",
        recordedAt: "2026-11-01T00:00:00.000Z",
      },
    ],
    category: TasteCategory.VisualDesign,
    discipline: discipline,
    signalCount: 4,
    lastSeenAt: "2026-11-01T00:00:00.000Z",
  };
}

function buildSection(preferences: ITasteJoinedPreference[]): ITasteSection<ITasteJoinedPreference> {
  return { preferences: preferences, distilledAt: "2026-11-02T00:00:00.000Z" };
}

describe("renderTasteProfileView", () => {
  it("renders the user-wide section, then each project, grouped by discipline in enum order", () => {
    const viewText = renderTasteProfileView(
      {
        userSection: buildSection([
          buildPreference("General taste", TasteDiscipline.General),
          buildPreference("Web taste", TasteDiscipline.WebUi),
        ]),
        projectSections: { p1: buildSection([buildPreference("App taste", TasteDiscipline.MobileApp)]) },
      },
      {},
    );

    const headingOrder = ["## User-wide", "### Web UI", "#### Web taste", "### General", "#### General taste", "## Project p1", "### Mobile app", "#### App taste"];
    const headingPositions = headingOrder.map((heading) => viewText.indexOf(heading));
    expect(headingPositions.every((position) => position >= 0)).toBe(true);
    expect([...headingPositions].sort((left, right) => left - right)).toEqual(headingPositions);
    expect(viewText).not.toContain("### Video editing");
  });

  it("shows each preference's context, category, support, last seen and evidence", () => {
    const viewText = renderTasteProfileView(
      { userSection: buildSection([buildPreference("Primary actions sit bottom-right", TasteDiscipline.WebUi)]), projectSections: {} },
      {},
    );

    expect(viewText).toContain("- Applies when: Dashboard toolbar");
    expect(viewText).toContain("- Category: VisualDesign");
    expect(viewText).toContain("- Signals: 4");
    expect(viewText).toContain("- Last seen: 2026-11-01T00:00:00.000Z");
    expect(viewText).toContain(
      '  - "move it to the right" (ReviewComment, 2026-11-01T00:00:00.000Z, https://github.com/acme/app/pull/1)',
    );
  });

  it("shows a row's context entry beneath it: context, examples, evidence, then the rules merged into it", () => {
    const withContext = {
      ...buildPreference("save: bottom-right", TasteDiscipline.WebUi),
      context: "Reviewer moved the save button twice",
      examples: { follows: "[Cancel] [Save]", breaks: "[Save] [Cancel]" },
      absorbed: [{ id: "tp_000000000002", statement: "Primary button on the right" }],
    };

    const viewText = renderTasteProfileView({ userSection: buildSection([withContext]), projectSections: {} }, {});

    const lineOrder = [
      "#### save: bottom-right",
      "- Applies when: Dashboard toolbar",
      "- Context: Reviewer moved the save button twice",
      "- Follows: [Cancel] [Save]",
      "- Evidence:",
      "- Absorbed:",
      "  - tp_000000000002: Primary button on the right",
    ];
    const linePositions = lineOrder.map((line) => viewText.indexOf(line));
    expect(linePositions.every((position) => position >= 0)).toBe(true);
    expect([...linePositions].sort((left, right) => left - right)).toEqual(linePositions);
  });

  it("shows the profile's, each section's and each row's times, estimated ones with their source, examples and merges with theirs", () => {
    const timedPreference: ITasteJoinedPreference = {
      ...buildPreference("save: bottom-right", TasteDiscipline.WebUi),
      createdAt: "2026-10-20T00:00:00.000Z",
      createdAtSource: TasteTimeSource.Signal,
      firstSeenAt: "2026-10-15T00:00:00.000Z",
      updatedAt: "2026-11-02T00:00:00.000Z",
      examples: { follows: "[Cancel] [Save]", breaks: "[Save] [Cancel]", writtenAt: "2026-11-02T00:00:00.000Z" },
      absorbed: [{ id: "tp_000000000002", statement: "Primary button on the right", absorbedAt: "2026-11-02T00:00:00.000Z" }],
    };

    const viewText = renderTasteProfileView(
      {
        createdAt: "2026-10-01T00:00:00.000Z",
        updatedAt: "2026-11-02T00:00:00.000Z",
        userSection: { ...buildSection([timedPreference]), createdAt: "2026-10-20T00:00:00.000Z", updatedAt: "2026-11-02T00:00:00.000Z" },
        projectSections: {},
      },
      { user: { status: TasteSectionUploadStatus.MatchesUploadedCopy, uploadedAt: "2026-11-03T00:00:00.000Z" } },
    );

    expect(viewText).toContain("Profile created: 2026-10-01T00:00:00.000Z · updated: 2026-11-02T00:00:00.000Z");
    expect(viewText).toContain(
      "Created: 2026-10-20T00:00:00.000Z · Updated: 2026-11-02T00:00:00.000Z · Distilled: 2026-11-02T00:00:00.000Z · Last uploaded: 2026-11-03T00:00:00.000Z",
    );
    expect(viewText).toContain(
      "- Created: 2026-10-20T00:00:00.000Z (estimated from the oldest supporting signal) · First seen: 2026-10-15T00:00:00.000Z · Updated: 2026-11-02T00:00:00.000Z · Last seen: 2026-11-01T00:00:00.000Z",
    );
    expect(viewText).toContain("- Examples written: 2026-11-02T00:00:00.000Z");
    expect(viewText).toContain("  - tp_000000000002: Primary button on the right (merged 2026-11-02T00:00:00.000Z)");
  });

  it("shows a preference's examples under it, and no example lines when it has none", () => {
    const withExamples = buildPreference("Open each email with what the reader gains", TasteDiscipline.Email);
    withExamples.examples = {
      follows: "Your checkout now passes every test we ran.",
      breaks: "I hope this email finds you well.\nLast week our team…",
    };

    const viewText = renderTasteProfileView({ userSection: buildSection([withExamples]), projectSections: {} }, {});
    const plainViewText = renderTasteProfileView(
      { userSection: buildSection([buildPreference("Primary actions sit bottom-right", TasteDiscipline.WebUi)]), projectSections: {} },
      {},
    );

    expect(viewText).toContain(
      "- Follows: Your checkout now passes every test we ran.\n- Breaks: I hope this email finds you well. Last week our team…\n",
    );
    expect(plainViewText).not.toContain("- Follows:");
    expect(plainViewText).not.toContain("- Breaks:");
  });

  it.each([
    [undefined, "Last uploaded: never uploaded"],
    [{ status: TasteSectionUploadStatus.NeverUploaded }, "Last uploaded: never uploaded"],
    [
      { status: TasteSectionUploadStatus.MatchesUploadedCopy, uploadedAt: "2026-11-03T00:00:00.000Z" },
      "Last uploaded: 2026-11-03T00:00:00.000Z — matches uploaded copy",
    ],
    [
      { status: TasteSectionUploadStatus.ChangedSinceUpload, uploadedAt: "2026-11-03T00:00:00.000Z" },
      "Last uploaded: 2026-11-03T00:00:00.000Z — changed since upload",
    ],
  ])("labels upload state %o as %s", (uploadReport, expectedLine) => {
    const viewText = renderTasteProfileView(
      { userSection: buildSection([buildPreference("x", TasteDiscipline.WebUi)]), projectSections: {} },
      uploadReport === undefined ? {} : { user: uploadReport },
    );

    expect(viewText).toContain(expectedLine);
  });

  it("drops no preference of any discipline", () => {
    const preferences = Object.values(TasteDiscipline).map((discipline) => buildPreference(`${discipline} taste`, discipline));

    const viewText = renderTasteProfileView({ userSection: buildSection(preferences), projectSections: {} }, {});

    for (const preference of preferences) {
      expect(viewText).toContain(`#### ${preference.statement}`);
    }
    expect(viewText).toContain("### Code");
    expect(viewText).toContain("### Email");
  });

  it("says the profile is empty when it has no sections", () => {
    expect(renderTasteProfileView({ userSection: null, projectSections: {} }, {})).toContain("No sections yet.");
  });
});