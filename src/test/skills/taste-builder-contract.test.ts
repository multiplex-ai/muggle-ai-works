/**
 * Static contract lint for the taste profile builder, the effect comparison and the consumers that record effect,
 * plus a fixture run of the fold the builder's write goes through.
 *
 * Prose is the implementation for the agents. These assertions do NOT catch an agent that reads the contract and
 * ignores it; the fold below is what holds the lessons regardless.
 */

import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { foldTasteSection } from "../../../packages/mcps/src/shared/taste-profile/taste-preference-fold.js";
import { indexTasteSignals } from "../../../packages/mcps/src/shared/taste-profile/taste-support-derivation.js";
import {
  TasteCategory,
  TasteDiscipline,
  TasteSignalKind,
  TasteSubject,
  type ITasteJoinedPreference,
} from "../../../packages/mcps/src/shared/taste-profile/types.js";
import { TASTE_ARTIFACT_SESSION_RULE } from "../../taste-check/constants.js";
import { sectionBody } from "./helpers/markdown-sections";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_DIR = path.resolve(__dirname, "../../../plugin");

const BUILDER = fs.readFileSync(path.join(PLUGIN_DIR, "agents", "taste-profile-builder.md"), "utf8");
const COMPARER = fs.readFileSync(path.join(PLUGIN_DIR, "agents", "taste-effect-comparer.md"), "utf8");
const SKILL = fs.readFileSync(path.join(PLUGIN_DIR, "skills", "muggle-taste-profile", "SKILL.md"), "utf8");
const ARTIFACT_TASTE = fs.readFileSync(path.join(PLUGIN_DIR, "skills", "_shared", "artifact-taste.md"), "utf8");
const EMAIL_FLOW = fs.readFileSync(
  path.join(PLUGIN_DIR, "skills", "_shared", "deliverable-categories", "email.md"),
  "utf8",
);

const COMPARE_OP = sectionBody(SKILL, /^## Compare$/m);
const VIEW_OP = sectionBody(SKILL, /^## View$/m);
const DISCIPLINES_OP = sectionBody(SKILL, /^## Disciplines$/m);
const EMAIL_TASTE_SECTION = sectionBody(EMAIL_FLOW, /^## Taste$/m);

describe("parser sanity: refuse to pass vacuously", () => {
  it("finds the sections it lints", () => {
    expect(COMPARE_OP.length).toBeGreaterThan(200);
    expect(VIEW_OP.length).toBeGreaterThan(200);
    expect(EMAIL_TASTE_SECTION.length).toBeGreaterThan(200);
  });
});

describe("the taste profile builder", () => {
  it("waits for the stored draft before listing signals, even when the reads could be batched", () => {
    const opening = BUILDER.slice(0, BUILDER.indexOf("## Input contract"));
    expect(opening).toMatch(/first tool call[^.]*`muggle-local-taste-profile-get`/i);
    expect(opening).toMatch(/wait for[^.]*before[^.]*`muggle-local-taste-signal-list`/i);
    expect(opening).toMatch(/never[^.]*parallel/i);
  });

  it("attaches restated evidence to the existing row without counting another preference", () => {
    const distill = sectionBody(BUILDER, /^## Distill$/m);
    expect(distill).toMatch(/draft already holds[^\n]*stored `id`[^\n]*`signalRefs`/);
    expect(BUILDER).toContain("a signal folded into a stored row adds none");
  });

  it("starts from the stored profile and folds only the signals the new-only read returns", () => {
    expect(BUILDER).toContain("## Start from what was learned");
    expect(BUILDER).toContain("muggle-local-taste-profile-get");
    expect(BUILDER).toMatch(/fold point/);
    expect(BUILDER).toMatch(/after the fold point/);
    expect(BUILDER).toContain("`muggle-local-taste-signal-list` with `isNewOnly: true`");
  });

  it("keeps a preference whose signals left the journal, and removes one only by retiring its id", () => {
    expect(BUILDER).toContain("A preference whose signals are no longer in the journal is not removed");
    expect(BUILDER).toContain("retiredPreferenceIds");
    expect(BUILDER).toContain("the user deleted it");
    expect(BUILDER).toContain("newer signals overturn it");
    expect(BUILDER).not.toMatch(/A rebuild sends every section, which replaces the old ones/);
    expect(BUILDER).toContain("Never clear a section during a build");
  });

  it("with a seed, still reads the stored profile and decides each stored preference against it", () => {
    expect(BUILDER).toContain("to start from as well as the stored profile");
    expect(BUILDER).toMatch(/With a `seed`, its preferences join the draft too/);
    expect(BUILDER).toContain("send it once under the stored `id`, never twice");
    expect(BUILDER).toContain("which only raise what its references give");
    expect(BUILDER).toContain("takes its seed `lastSeenAt` as `firstSeenAt`");
    expect(BUILDER).toContain("a stored or merged preference folds the new signals Read returns");
    expect(BUILDER).toContain("a seed-only preference folds signals after the seed section's `distilledAt`");
    expect(BUILDER).toContain("A stored preference without one is sent again with one");
  });

  it("converges at the cap instead of cutting, and stops and reports when nothing more fits", () => {
    expect(BUILDER).toContain("A lesson is never cut to fit an allowance");
    expect(BUILDER).toContain("converge only when a section's draft exceeds an allowance");
    expect(BUILDER).toMatch(/1\. \*\*Duplicates\.\*\*[\s\S]*2\. \*\*Overlaps\.\*\*[\s\S]*3\. \*\*Tightening\.\*\*/);
    expect(BUILDER).toContain("Merge the lowest-ranked rows first");
    expect(BUILDER).toContain("The scope widens to the union of their scopes and no further");
    expect(BUILDER).toContain("**When convergence cannot fit.**");
    expect(BUILDER).toContain("Never cut a lesson to fit");
    expect(BUILDER).not.toMatch(/trims evidence|Cut preferences from the bottom/);
  });

  it("never merges across discipline, subject or chat backing, nor conflicting or user-edited rows", () => {
    expect(BUILDER).toContain("across disciplines or subjects, or `Code` with `General`");
    expect(BUILDER).toContain("two rows that conflict");
    expect(BUILDER).toContain("a chat-backed row with one that is not");
    expect(BUILDER).toContain("a row the user edited or added into another");
  });

  it("writes rows to the wording bar and keeps context, examples and evidence in the context entry", () => {
    expect(BUILDER).toContain("### Row wording");
    expect(BUILDER).toContain("`statement` at most 12 words; `appliesWhen` at most 8");
    for (const vagueTerm of ["clean", "nice", "proper", "simple", "appropriate", "airy"]) {
      expect(BUILDER).toContain(`\`${vagueTerm}\``);
    }
    expect(BUILDER).toContain("**One term per concept.**");
    expect(BUILDER).toContain("Its context entry, sent beside the row's fields");
    expect(BUILDER).toContain("`signalRefs`");
    expect(BUILDER).toContain("contextPreferenceIds");
  });

  it("reports every convergence and any overflow", () => {
    expect(BUILDER).toContain("converged <section name>: <survivorId> absorbed <absorbed ids>");
    expect(BUILDER).toContain("overflow <section name> (<allowance>)");
    expect(BUILDER).toContain("could not merge");
  });

  it("keeps ids, and a merge keeps the older one through mergedPreferences", () => {
    expect(BUILDER).toMatch(/keep the stored one on every preference/);
    expect(BUILDER).toContain("the merged preference keeps the **older** `id`");
    expect(BUILDER).toContain("`mergedPreferences`");
    expect(BUILDER).toContain("counts a signal both cite once");
  });

  it("reads chat choices instead of ignoring them", () => {
    expect(BUILDER).not.toMatch(/Ignore every `ChatChoice` signal/);
    expect(BUILDER).toContain("`ChatChoice` signals are signals like any other");
  });

  it("sets a subject on every preference and never files code taste as General", () => {
    expect(BUILDER).toContain("`subject`, on every preference");
    for (const subject of Object.values(TasteSubject)) {
      expect(BUILDER).toContain(`\`${subject}\``);
    }
    expect(BUILDER).toContain("`Code` is never `General`");
    expect(BUILDER).toMatch(/\*\*Re-file\*\* every stored `General` preference whose evidence is about how code/);
  });

  it("leaves every count and time to the write, and names each signal it read as folded or set aside", () => {
    expect(BUILDER).toContain("never count them yourself");
    expect(BUILDER).not.toMatch(/adds 1 to|add 1 to/);
    expect(BUILDER).not.toContain("repeatCorrectionsByDay");
    expect(BUILDER).not.toMatch(/`distilledAt`: now/);
    expect(BUILDER).toContain("Never send `signalCount`, `firstSeenAt`, `lastSeenAt` or repeat corrections");
    expect(BUILDER).toContain("ends in a preference's `signalRefs` or in `setAsideSignals`");
  });

  it("answers the unknown-signal and missing-subject refusals by fixing and writing again", () => {
    expect(BUILDER).toContain("`UNKNOWN_SIGNAL` → each named id is no signal the journal holds");
    expect(BUILDER).toContain("`MISSING_SUBJECT` → send each named preference again under its `id` with a `subject`");
  });

  it("never releases a held upload itself", () => {
    expect(BUILDER).toContain("`held-shrink` → never confirm it yourself");
    expect(BUILDER).toContain("needs-input: shrink");
  });
});

describe("the fold the builder writes through", () => {
  const learnedPreference: ITasteJoinedPreference = {
    id: "tp_0123456789ab",
    subject: TasteSubject.Product,
    statement: "Keep exported types in their own types file",
    appliesWhen: "Adding an exported interface or enum",
    evidence: [
      { kind: TasteSignalKind.ReviewComment, excerpt: "types in types.ts", recordedAt: "2026-12-09T00:00:00.000Z" },
      { kind: TasteSignalKind.ReviewComment, excerpt: "move this interface", recordedAt: "2026-12-01T00:00:00.000Z" },
    ],
    category: TasteCategory.Naming,
    discipline: TasteDiscipline.Code,
    signalCount: 12,
    lastSeenAt: "2026-12-09T00:00:00.000Z",
  };

  it("keeps a preference whose signals are absent from the journal, with its prior support", () => {
    const rebuiltFromPartialJournal = {
      distilledAt: "2026-12-14T00:00:00.000Z",
      preferences: [{ ...learnedPreference, signalCount: 1, evidence: [learnedPreference.evidence[0]] }],
    };

    const foldedSection = foldTasteSection(
      "user",
      { distilledAt: "2026-12-10T00:00:00.000Z", preferences: [learnedPreference] },
      rebuiltFromPartialJournal,
      { retiredPreferenceIds: [], mergedPreferences: [] },
      indexTasteSignals([]),
    ).foldedSection;

    expect(foldedSection.preferences).toHaveLength(1);
    expect(foldedSection.preferences[0].signalCount).toBe(12);
    expect(foldedSection.preferences[0].evidence).toEqual(learnedPreference.evidence);
  });
});

describe("the Compare op and its agent", () => {
  it("runs only on request, in the background, through the pinned comparer", () => {
    expect(COMPARE_OP).toContain("never starts on its own");
    expect(COMPARE_OP).toContain("**in the background**");
    expect(COMPARE_OP).toContain("muggle:taste-effect-comparer");
  });

  it("adds Studio only on explicit include, since it bills the wallet", () => {
    expect(COMPARE_OP).toContain("`includeStudio: true` only when the user asked");
    expect(COMPARER).toContain("Default `false`");
  });

  it("requests context for the top rows and every flagged id before applying the situation ceiling", () => {
    const read = sectionBody(COMPARER, /^## Read$/m);
    expect(read).toMatch(/explicit `preferenceIds`[^.]*only/i);
    expect(read).toMatch(/20[^.]*`signalCount`[\s\S]*`effectSummary\.preferenceEffects`[\s\S]*`isNotTakingHold: true`/);
    expect(read).toMatch(/deduplicated union[^.]*`contextPreferenceIds`[\s\S]*muggle-local-taste-signal-list/);
    expect(read).toMatch(/60 situations[^.]*after/i);
  });

  it("caps situations, judges blind with shuffled labels, writes a dated local report and records results", () => {
    expect(COMPARER).toContain("At most 3 situations per preference and 60 in all");
    expect(COMPARER).toContain("coin flip");
    expect(COMPARER).toMatch(/never pass it/);
    expect(COMPARER).toContain("~/.muggle-ai/taste/effect/reports/<YYYY-MM-DD>.md");
    expect(COMPARER).toContain("muggle-local-taste-comparison-record");
    expect(COMPARER).toContain("Nothing you produce leaves the machine");
  });

  it("builds situations from the preference's own signals without leaking the answer", () => {
    expect(COMPARER).toContain("from its own signals");
    expect(COMPARER).toContain("the arm must not see the answer");
    expect(COMPARER).toContain("**new work**, signals recorded after the preference's `firstSeenAt` (its first supporting signal's time)");
  });
});

describe("the View op", () => {
  it("prints the effect summary and each preference's effect", () => {
    expect(VIEW_OP).toContain("effectSummary");
    expect(VIEW_OP).toContain("signals, created, first seen, last seen");
    expect(VIEW_OP).toContain("repeat corrections in the last two weeks against the two before");
    expect(VIEW_OP).toContain("**not taking hold**");
    expect(VIEW_OP).toContain("**dead weight**");
  });
});

describe("consumers record what they applied", () => {
  it("the artifact check records every row it judges itself", () => {
    expect(ARTIFACT_TASTE).toContain("records every judged row itself");
    expect(ARTIFACT_TASTE).toContain('`consumer: "ArtifactCheck"`');
  });

  it("an email or text drafted only in a reply records Applied", () => {
    expect(ARTIFACT_TASTE).toContain("muggle-local-taste-application-record");
    expect(ARTIFACT_TASTE).toContain('`consumer: "EmailDrafting"` for an email and `"CodingAgent"` otherwise');
    expect(TASTE_ARTIFACT_SESSION_RULE).toContain(
      "muggle-local-taste-application-record (consumer EmailDrafting for an email, CodingAgent otherwise; outcome Applied)",
    );
  });

  it("an agent doing a custom discipline's work reads it plus General", () => {
    expect(ARTIFACT_TASTE).toContain("takes its `td_` id");
    expect(ARTIFACT_TASTE).toContain('disciplines: ["<discipline or td_ id>"]');
  });

  it("the email check runs the artifact check on the rendered message", () => {
    expect(EMAIL_TASTE_SECTION).toContain("muggle-local-taste-artifact-check");
    expect(EMAIL_TASTE_SECTION).toContain('`deliverableDiscipline: "Email"`');
    expect(EMAIL_TASTE_SECTION).toContain("A violation that stands makes the verdict `FAIL`");
  });
});

describe("custom disciplines", () => {
  it("the builder files and re-files taste under defined custom disciplines only", () => {
    expect(BUILDER).toContain("customDisciplines");
    expect(BUILDER).toContain("re-file each stored preference about its work under its `id`");
    expect(BUILDER).toContain("`UNKNOWN_DISCIPLINE`");
  });

  it("the skill lists, creates, renames and deletes them", () => {
    for (const toolName of ["list", "create", "rename", "delete"]) {
      expect(DISCIPLINES_OP).toContain(`muggle-local-taste-discipline-${toolName}`);
    }
  });
});
