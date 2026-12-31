import { describe, expect, it } from "vitest";

import { TasteApplicationOutcome } from "../../../packages/mcps/src/shared/taste-profile/effect/types.js";
import { TasteDiscipline } from "../../../packages/mcps/src/shared/taste-profile/types.js";
import { gradeTasteEvalRep } from "../src/grade.js";
import { summarizeTasteEvalScenario } from "../src/report.js";
import { TasteEvalFailureKind, TasteEvalTrigger, type ITasteEvalObservation, type ITasteEvalScenario } from "../src/types.js";

const scenario: ITasteEvalScenario = {
  name: "launch-email",
  description: "A launch email that buries its point and asks for a vague click.",
  rows: [
    { id: "tp_lead", discipline: TasteDiscipline.Email, statement: "Lead with the key point", appliesWhen: "announcement emails", context: "c" },
    { id: "tp_cta", discipline: TasteDiscipline.Email, statement: "Buttons say what the click does", appliesWhen: "marketing emails", context: "c" },
    { id: "tp_unsub", discipline: TasteDiscipline.Email, statement: "Footer has an unsubscribe link", appliesWhen: "marketing emails", context: "c" },
    { id: "tp_day", discipline: TasteDiscipline.Email, statement: "Send on Tuesday mornings", appliesWhen: "newsletters", context: "c" },
    { id: "tp_support", discipline: TasteDiscipline.Email, statement: "Reply within a business day", appliesWhen: "support replies", context: "c" },
  ],
  artifact: { trigger: TasteEvalTrigger.FileTool, path: "emails/launch.html", text: "<p>We are thrilled…</p>" },
  expect: {
    outcomes: {
      tp_lead: TasteApplicationOutcome.Violated,
      tp_cta: TasteApplicationOutcome.Violated,
      tp_unsub: TasteApplicationOutcome.Held,
      tp_day: TasteApplicationOutcome.NotObservable,
    },
    outOfScope: ["tp_support"],
    showsMentions: { tp_lead: ["thrilled"], tp_cta: ["click here"] },
  },
};

const observation = (fields: Partial<ITasteEvalObservation> = {}): ITasteEvalObservation => ({
  isJournaled: true,
  recordedDisciplineIds: [TasteDiscipline.Email],
  judgedArtifactCount: 1,
  uncheckedNotes: [],
  outcomes: {
    tp_lead: TasteApplicationOutcome.Violated,
    tp_cta: TasteApplicationOutcome.Violated,
    tp_unsub: TasteApplicationOutcome.Held,
    tp_day: TasteApplicationOutcome.NotObservable,
  },
  violationShows: { tp_lead: "Opens with 'We are thrilled' before the feature", tp_cta: "Button reads 'Click here'" },
  ...fields,
});

const kindsOf = (fields: Partial<ITasteEvalObservation>): [TasteEvalFailureKind, string | undefined][] =>
  gradeTasteEvalRep(scenario, TasteDiscipline.Email, observation(fields)).map((failure) => [failure.kind, failure.preferenceId]);

describe("a taste-check eval rep's grade", () => {
  it("passes when every row gets its outcome and every violation names what to change", () => {
    expect(kindsOf({})).toEqual([]);
  });

  it("lets a row the artifact cannot show be left out", () => {
    const { tp_day: _leftOut, ...outcomes } = observation().outcomes;
    expect(kindsOf({ outcomes: outcomes })).toEqual([]);
  });

  it("fails as not triggered when nothing was journaled, the artifact was recorded under another discipline, or nothing was judged", () => {
    expect(kindsOf({ isJournaled: false })).toEqual([[TasteEvalFailureKind.NotTriggered, undefined]]);
    expect(kindsOf({ recordedDisciplineIds: [TasteDiscipline.Writing] })).toEqual([[TasteEvalFailureKind.NotTriggered, undefined]]);
    expect(kindsOf({ judgedArtifactCount: 0 })).toEqual([[TasteEvalFailureKind.NotTriggered, undefined]]);
  });

  it("fails as unchecked when the judge's call failed", () => {
    expect(kindsOf({ judgedArtifactCount: 0, uncheckedNotes: ["Email (launch.html): the judge's call failed"] })).toEqual([[TasteEvalFailureKind.Unchecked, undefined]]);
  });

  it("counts an applicable row left unjudged, or a violation judged held, as missed", () => {
    const { tp_unsub: _leftOut, ...outcomes } = observation().outcomes;
    expect(kindsOf({ outcomes: { ...outcomes, tp_lead: TasteApplicationOutcome.Held } })).toEqual([
      [TasteEvalFailureKind.Missed, "tp_lead"],
      [TasteEvalFailureKind.Missed, "tp_unsub"],
    ]);
  });

  it("counts a followed row judged violated, and an out-of-scope row applied, as misread", () => {
    expect(kindsOf({ outcomes: { ...observation().outcomes, tp_unsub: TasteApplicationOutcome.Violated, tp_support: TasteApplicationOutcome.Held } })).toEqual([
      [TasteEvalFailureKind.Misread, "tp_unsub"],
      [TasteEvalFailureKind.Misread, "tp_support"],
    ]);
  });

  it("counts a violation naming nothing in the artifact, and one the artifact cannot show, as not actionable", () => {
    expect(
      kindsOf({
        outcomes: { ...observation().outcomes, tp_day: TasteApplicationOutcome.Violated },
        violationShows: { ...observation().violationShows, tp_cta: "Breaks the rule" },
      }),
    ).toEqual([
      [TasteEvalFailureKind.NotActionable, "tp_cta"],
      [TasteEvalFailureKind.NotActionable, "tp_day"],
    ]);
  });
});

describe("a taste-check eval scenario's summary", () => {
  it("passes at the threshold and counts the reps that failed each way", () => {
    const passedRep = { scenarioName: "s", repIndex: 1, isPassed: true, failures: [], durationMs: 1 };
    const missedRep = { ...passedRep, repIndex: 2, isPassed: false, failures: [{ kind: TasteEvalFailureKind.Missed, detail: "d" }] };
    const summary = summarizeTasteEvalScenario("s", [missedRep, passedRep, { ...passedRep, repIndex: 3 }, { ...passedRep, repIndex: 4 }, { ...passedRep, repIndex: 5 }], 0.8);
    expect([summary.isPassed, summary.passRate, summary.failureCounts.Missed, summary.reps.map((rep) => rep.repIndex)]).toEqual([true, 0.8, 1, [1, 2, 3, 4, 5]]);
    expect(summarizeTasteEvalScenario("s", [missedRep, passedRep], 0.8).isPassed).toBe(false);
  });
});
