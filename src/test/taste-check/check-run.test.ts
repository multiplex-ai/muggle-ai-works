import * as fs from "fs";
import * as path from "path";
import { describe, expect, it } from "vitest";

import { listTasteApplications } from "../../../packages/mcps/src/shared/taste-profile/effect/taste-effect-store.js";
import {
  TasteApplicationOutcome,
  TasteConsumer,
  TasteKeptViolationReason,
} from "../../../packages/mcps/src/shared/taste-profile/effect/types.js";
import { TasteDiscipline } from "../../../packages/mcps/src/shared/taste-profile/types.js";
import { appendTasteCheckEvents } from "../../taste-check/check-ledger-store.js";
import { getTasteCheckModelCallLedgerPath, getTasteCheckSessionPaths } from "../../taste-check/check-paths.js";
import { toTasteFindingId } from "../../taste-check/check-run.js";
import { TASTE_CHECK_LAST_HOLD_LINE, TASTE_CHECK_MAX_CALLS_PER_DAY, TASTE_CHECK_QUIET_PERIOD_SECONDS } from "../../taste-check/constants.js";
import { TasteArtifactSource, TasteCheckTrigger } from "../../taste-check/types.js";
import {
  FIXTURE_CUSTOM_DISCIPLINE_ID,
  FIXTURE_ROW_IDS,
  FIXTURE_SESSION_ID,
  confirmAnswer,
  createTasteCheckFixture,
  judgeAnswer,
  runFixtureCheck,
  writeTouchedFile,
} from "./taste-check-fixture.js";

const rowIdsOf = (input: unknown): string[] => (input as { rows: { preferenceId: string }[] }).rows.map((row) => row.preferenceId);

describe("the artifact check", () => {
  it("judges a document against Writing and General rows, leaves way-of-working rows out, and records each judged row", () => {
    const fixture = createTasteCheckFixture();
    const docPath = writeTouchedFile(fixture, "docs/design.md", "# Design\n\nThe problem.");
    fixture.judge.answers.push(
      judgeAnswer(docPath, TasteDiscipline.Writing, [
        [FIXTURE_ROW_IDS.writing, TasteApplicationOutcome.Held],
        [FIXTURE_ROW_IDS.general, TasteApplicationOutcome.NotObservable],
      ]),
    );

    const outcome = runFixtureCheck(fixture);

    expect(rowIdsOf(fixture.judge.queries[0].input).sort()).toEqual(
      [FIXTURE_ROW_IDS.writing, FIXTURE_ROW_IDS.general, FIXTURE_ROW_IDS.custom].sort(),
    );
    expect(outcome.isHolding).toBe(false);
    expect(outcome.judgedArtifactCount).toBe(1);
    expect(listTasteApplications(fixture.dataDir)).toEqual([
      expect.objectContaining({ preferenceId: FIXTURE_ROW_IDS.writing, consumer: TasteConsumer.ArtifactCheck, outcome: TasteApplicationOutcome.Held, ref: docPath, artifactDisciplineId: TasteDiscipline.Writing }),
      expect.objectContaining({ preferenceId: FIXTURE_ROW_IDS.general, outcome: TasteApplicationOutcome.NotObservable, ref: docPath }),
    ]);
  });

  it("holds the turn on a confirmed violation, then records the fixed version and lets the turn end", () => {
    const fixture = createTasteCheckFixture();
    const docPath = writeTouchedFile(fixture, "docs/design.md", "# Design\n\nSome background first.");
    fixture.judge.answers.push(judgeAnswer(docPath, TasteDiscipline.Writing, [[FIXTURE_ROW_IDS.writing, TasteApplicationOutcome.Violated]]));
    fixture.judge.answers.push(confirmAnswer([TasteApplicationOutcome.Violated]));
    const sessionPaths = getTasteCheckSessionPaths(fixture.dataDir, FIXTURE_SESSION_ID);

    const held = runFixtureCheck(fixture);

    const findingId = toTasteFindingId(docPath, FIXTURE_ROW_IDS.writing);
    expect(held.isHolding).toBe(true);
    expect(held.holdText).toContain(findingId);
    expect(held.holdText).toContain("(hold 1 of 3)");
    expect(held.holdText).toContain("Open a design doc with the problem");
    expect(fs.existsSync(sessionPaths.holdingPath)).toBe(true);
    expect(fs.readFileSync(sessionPaths.undeliveredPath, "utf-8")).toBe(held.holdText);

    writeTouchedFile(fixture, "docs/design.md", "# Design\n\nThe problem: exports are slow.");
    fixture.judge.answers.push(judgeAnswer(docPath, TasteDiscipline.Writing, [[FIXTURE_ROW_IDS.writing, TasteApplicationOutcome.Held]]));
    const fixed = runFixtureCheck(fixture);

    expect(fixed.isHolding).toBe(false);
    expect(fixed.fixedCount).toBe(1);
    expect(fs.existsSync(sessionPaths.holdingPath)).toBe(false);
    expect(listTasteApplications(fixture.dataDir).map((application) => application.outcome)).toEqual([
      TasteApplicationOutcome.Violated,
      TasteApplicationOutcome.Held,
    ]);
  });

  it("drops a violation its context entry does not reach and records a refuted one as held", () => {
    const fixture = createTasteCheckFixture();
    const docPath = writeTouchedFile(fixture, "docs/design.md", "# Design");
    fixture.judge.answers.push(
      judgeAnswer(docPath, TasteDiscipline.Writing, [
        [FIXTURE_ROW_IDS.writing, TasteApplicationOutcome.Violated],
        [FIXTURE_ROW_IDS.general, TasteApplicationOutcome.Violated],
      ]),
    );
    fixture.judge.answers.push(confirmAnswer(["NotApplicable", TasteApplicationOutcome.Held]));

    const outcome = runFixtureCheck(fixture);

    const confirmInput = fixture.judge.queries[1].input as { violations: { context: string; examples: { breaks: string } }[] };
    expect(confirmInput.violations[0].context).toBe(`Context of ${FIXTURE_ROW_IDS.writing}`);
    expect(confirmInput.violations[0].examples.breaks).toBe(`breaks ${FIXTURE_ROW_IDS.writing}`);
    expect(outcome.isHolding).toBe(false);
    expect(listTasteApplications(fixture.dataDir)).toEqual([
      expect.objectContaining({ preferenceId: FIXTURE_ROW_IDS.general, outcome: TasteApplicationOutcome.Held }),
    ]);
  });

  it("takes a violation the agent's report keeps off the hold and records why", () => {
    const fixture = createTasteCheckFixture();
    const docPath = writeTouchedFile(fixture, "docs/design.md", "# Design");
    fixture.judge.answers.push(judgeAnswer(docPath, TasteDiscipline.Writing, [[FIXTURE_ROW_IDS.writing, TasteApplicationOutcome.Violated]]));
    fixture.judge.answers.push(confirmAnswer([TasteApplicationOutcome.Violated]));
    runFixtureCheck(fixture);
    const findingId = toTasteFindingId(docPath, FIXTURE_ROW_IDS.writing);

    const kept = runFixtureCheck(fixture, { lastAssistantMessage: `Done.\nKept ${findingId} (repository-standard): the repository's doc template opens with context` });

    expect(kept.isHolding).toBe(false);
    expect(kept.keptCount).toBe(1);
    expect(listTasteApplications(fixture.dataDir)[0]).toMatchObject({
      outcome: TasteApplicationOutcome.Violated,
      keptReason: TasteKeptViolationReason.RepositoryStandard,
      keptNote: "the repository's doc template opens with context",
    });
  });

  it("releases the hold after three blocks on one batch", () => {
    const fixture = createTasteCheckFixture();
    const docPath = writeTouchedFile(fixture, "docs/design.md", "# Design");
    fixture.judge.answers.push(judgeAnswer(docPath, TasteDiscipline.Writing, [[FIXTURE_ROW_IDS.writing, TasteApplicationOutcome.Violated]]));
    fixture.judge.answers.push(confirmAnswer([TasteApplicationOutcome.Violated]));

    const holds = [runFixtureCheck(fixture), runFixtureCheck(fixture), runFixtureCheck(fixture)];
    const released = runFixtureCheck(fixture);

    expect(holds.map((hold) => hold.blockCount)).toEqual([1, 2, 3]);
    expect(holds[2].holdText).toContain(TASTE_CHECK_LAST_HOLD_LINE);
    expect(released.isHolding).toBe(false);
    expect(released.standingViolations).toEqual([]);
    expect(fixture.judge.queries).toHaveLength(2);
  });

  it("does not judge an artifact again while its content is unchanged", () => {
    const fixture = createTasteCheckFixture();
    const docPath = writeTouchedFile(fixture, "docs/design.md", "# Design");
    fixture.judge.answers.push(judgeAnswer(docPath, TasteDiscipline.Writing, [[FIXTURE_ROW_IDS.writing, TasteApplicationOutcome.Held]]));
    runFixtureCheck(fixture);

    writeTouchedFile(fixture, "docs/design.md", "# Design");
    runFixtureCheck(fixture);

    expect(fixture.judge.queries).toHaveLength(1);
  });

  it("waits while usage is near its limit, naming the batch unchecked and keeping the next check due", () => {
    const fixture = createTasteCheckFixture();
    writeTouchedFile(fixture, "docs/design.md", "# Design");
    fixture.usage.isNearLimit = true;

    const outcome = runFixtureCheck(fixture);

    expect(fixture.judge.queries).toHaveLength(0);
    expect(outcome.isHolding).toBe(false);
    expect(outcome.holdText).toContain("Not checked");
    expect(fs.existsSync(getTasteCheckSessionPaths(fixture.dataDir, FIXTURE_SESSION_ID).pendingPath)).toBe(true);
  });

  it("stops at its own daily ceiling", () => {
    const fixture = createTasteCheckFixture();
    writeTouchedFile(fixture, "docs/design.md", "# Design");
    const today = new Date(fixture.clock.nowMs).toISOString().slice(0, 10);
    fs.mkdirSync(path.dirname(getTasteCheckModelCallLedgerPath(fixture.dataDir)), { recursive: true });
    fs.writeFileSync(getTasteCheckModelCallLedgerPath(fixture.dataDir), JSON.stringify({ modelCallDay: today, modelCallCount: TASTE_CHECK_MAX_CALLS_PER_DAY }));

    const outcome = runFixtureCheck(fixture);

    expect(fixture.judge.queries).toHaveLength(0);
    expect(outcome.uncheckedNotes.join("\n")).toContain("60 calls for today are spent");
  });

  it("never holds the turn on a run's screens", () => {
    const fixture = createTasteCheckFixture();
    const screenshotDir = path.join(fixture.dataDir, "sessions", "run-123456", "electron-runtime", "screenshot");
    fs.mkdirSync(screenshotDir, { recursive: true });
    fs.writeFileSync(path.join(screenshotDir, "step001.jpg"), Buffer.from([0xff, 0xd8, 0xff]));
    appendTasteCheckEvents(getTasteCheckSessionPaths(fixture.dataDir, FIXTURE_SESSION_ID), [
      { source: TasteArtifactSource.LocalRun, runId: "run-123456", at: Math.floor(fixture.clock.nowMs / 1_000) },
    ]);
    fixture.judge.answers.push(judgeAnswer("run:run-123456", TasteDiscipline.WebUi, [[FIXTURE_ROW_IDS.webUi, TasteApplicationOutcome.Violated]]));
    fixture.judge.answers.push(confirmAnswer([TasteApplicationOutcome.Violated]));

    const outcome = runFixtureCheck(fixture);

    expect(fixture.judge.queries[0].images).toHaveLength(1);
    expect(outcome.isHolding).toBe(false);
    expect(outcome.advisoryFindings).toHaveLength(1);
    expect(outcome.holdText).toContain("run screens");
  });

  it("judges in the background only the artifacts quiet for the quiet period", () => {
    const fixture = createTasteCheckFixture();
    const quietPath = writeTouchedFile(fixture, "docs/old.md", "# Old", fixture.clock.nowMs - (TASTE_CHECK_QUIET_PERIOD_SECONDS + 60) * 1_000);
    writeTouchedFile(fixture, "docs/new.md", "# New", fixture.clock.nowMs - 60 * 1_000);
    fixture.judge.answers.push(judgeAnswer(quietPath, TasteDiscipline.Writing, [[FIXTURE_ROW_IDS.writing, TasteApplicationOutcome.Held]]));

    const outcome = runFixtureCheck(fixture, { trigger: TasteCheckTrigger.QuietPeriod });

    const judgedRefs = (fixture.judge.queries[0].input as { artifacts: { artifactRef: string }[] }).artifacts.map((artifact) => artifact.artifactRef);
    expect(judgedRefs).toEqual([quietPath]);
    expect(outcome.judgedArtifactCount).toBe(1);
    expect(fs.existsSync(getTasteCheckSessionPaths(fixture.dataDir, FIXTURE_SESSION_ID).quietDuePath)).toBe(true);
  });

  it("lets the judge place a document under a custom discipline's covers line, but never source code", () => {
    const fixture = createTasteCheckFixture();
    const deckPath = writeTouchedFile(fixture, "slides/deck.md", "# Slide 1");
    const sourcePath = writeTouchedFile(fixture, "src/index.ts", "export const answer = 42;\n");
    fixture.judge.answers.push(judgeAnswer(deckPath, FIXTURE_CUSTOM_DISCIPLINE_ID, [[FIXTURE_ROW_IDS.custom, TasteApplicationOutcome.Held]]));
    fixture.judge.answers.push(judgeAnswer(sourcePath, FIXTURE_CUSTOM_DISCIPLINE_ID, [[FIXTURE_ROW_IDS.custom, TasteApplicationOutcome.Held]]));

    runFixtureCheck(fixture);

    const codeQuery = fixture.judge.queries.find((query) => rowIdsOf(query.input).includes(FIXTURE_ROW_IDS.code));
    expect(codeQuery && rowIdsOf(codeQuery.input)).not.toContain(FIXTURE_ROW_IDS.custom);
    expect(listTasteApplications(fixture.dataDir)).toEqual([
      expect.objectContaining({ preferenceId: FIXTURE_ROW_IDS.custom, ref: deckPath, artifactDisciplineId: FIXTURE_CUSTOM_DISCIPLINE_ID }),
    ]);
  });

  it("forgets an artifact deleted since its touch", () => {
    const fixture = createTasteCheckFixture();
    const docPath = writeTouchedFile(fixture, "docs/gone.md", "# Gone");
    fs.rmSync(docPath);

    const outcome = runFixtureCheck(fixture);

    expect(fixture.judge.queries).toHaveLength(0);
    expect(outcome.judgedArtifactCount).toBe(0);
  });
});
