import * as fs from "fs";
import * as path from "path";
import { describe, expect, it } from "vitest";

import { HostId } from "../../../packages/mcps/src/shared/hosts/types.js";
import { TasteApplicationOutcome } from "../../../packages/mcps/src/shared/taste-profile/effect/types.js";
import { TasteDiscipline } from "../../../packages/mcps/src/shared/taste-profile/types.js";
import { answerCodexTurnEnd } from "../../taste-check/check-gate.js";
import { readTasteCheckLedger, writeTasteCheckLedger } from "../../taste-check/check-ledger-store.js";
import { getTasteCheckSessionPaths } from "../../taste-check/check-paths.js";
import { parseKeptViolations, renderTasteCheckText } from "../../taste-check/check-text.js";
import { TASTE_CHECK_CODEX_RUN_INSTRUCTION, TASTE_CHECK_FIRST_TOUCH_HEADING } from "../../taste-check/constants.js";
import { answerTasteArtifactTouch } from "../../taste-check/first-touch.js";
import { TasteKeptViolationReason } from "../../../packages/mcps/src/shared/taste-profile/effect/types.js";
import { TasteCheckTrigger, type ITasteCheckFinding } from "../../taste-check/types.js";
import { FIXTURE_ROW_IDS, FIXTURE_SESSION_ID, confirmAnswer, createTasteCheckFixture, judgeAnswer, runFixtureCheck, writeTouchedFile } from "./taste-check-fixture.js";

function touchPayload(fixtureRepoDir: string, relativePath: string): Record<string, unknown> {
  return { session_id: FIXTURE_SESSION_ID, cwd: fixtureRepoDir, tool_name: "Write", tool_input: { file_path: path.join(fixtureRepoDir, relativePath) } };
}

const contextOf = (hookOutput: string): string =>
  (JSON.parse(hookOutput) as { hookSpecificOutput?: { additionalContext?: string } }).hookSpecificOutput?.additionalContext ?? "";

describe("a file tool's touch", () => {
  it("delivers a discipline's rows with its first artifact of the session, once", () => {
    const fixture = createTasteCheckFixture();

    const firstTouch = contextOf(answerTasteArtifactTouch(touchPayload(fixture.repoDir, "src/a.ts"), fixture.deps, HostId.ClaudeCode));
    const secondTouch = answerTasteArtifactTouch(touchPayload(fixture.repoDir, "src/b.ts"), fixture.deps, HostId.ClaudeCode);

    expect(firstTouch).toContain(TASTE_CHECK_FIRST_TOUCH_HEADING);
    expect(firstTouch).toContain("- Doc-comment every export (any work) [tp_000000000004]");
    expect(firstTouch).toContain("  Breaks: breaks tp_000000000004");
    expect(secondTouch).toBe("{}");
  });

  it("delivers nothing for a discipline whose rows ride in the session", () => {
    const fixture = createTasteCheckFixture();

    expect(answerTasteArtifactTouch(touchPayload(fixture.repoDir, "docs/a.md"), fixture.deps, HostId.ClaudeCode)).toBe("{}");
  });

  it("joins the findings a background check left to the tool result, once", () => {
    const fixture = createTasteCheckFixture();
    const sessionPaths = getTasteCheckSessionPaths(fixture.dataDir, FIXTURE_SESSION_ID);
    fs.mkdirSync(path.dirname(sessionPaths.undeliveredPath), { recursive: true });
    fs.writeFileSync(sessionPaths.undeliveredPath, "Muggle artifact check: 1 taste violation stands");

    const delivered = contextOf(answerTasteArtifactTouch(touchPayload(fixture.repoDir, "docs/a.md"), fixture.deps, HostId.ClaudeCode));

    expect(delivered).toBe("Muggle artifact check: 1 taste violation stands");
    expect(fs.existsSync(sessionPaths.undeliveredPath)).toBe(false);
  });
});

describe("Codex's turn-end gate", () => {
  const stopPayload = (fixtureRepoDir: string, closingMessage = "Done."): Record<string, unknown> => ({
    session_id: FIXTURE_SESSION_ID,
    cwd: fixtureRepoDir,
    hook_event_name: "Stop",
    last_assistant_message: closingMessage,
  });

  it("asks the agent to run the check while artifacts wait, naming the session", () => {
    const fixture = createTasteCheckFixture();
    writeTouchedFile(fixture, "docs/design.md", "# Design");

    const gateOutput = JSON.parse(answerCodexTurnEnd(stopPayload(fixture.repoDir), fixture.deps, HostId.Codex)) as { decision: string; reason: string };

    expect(gateOutput.decision).toBe("block");
    expect(gateOutput.reason).toContain(TASTE_CHECK_CODEX_RUN_INSTRUCTION);
    expect(gateOutput.reason).toContain(`sessionId: ${FIXTURE_SESSION_ID}`);
  });

  it("holds on standing violations with the check's text, and releases after three blocks", () => {
    const fixture = createTasteCheckFixture();
    const docPath = writeTouchedFile(fixture, "docs/design.md", "# Design");
    fixture.judge.answers.push(judgeAnswer(docPath, TasteDiscipline.Writing, [[FIXTURE_ROW_IDS.writing, TasteApplicationOutcome.Violated]]));
    fixture.judge.answers.push(confirmAnswer([TasteApplicationOutcome.Violated]));
    runFixtureCheck(fixture, { host: HostId.Codex, trigger: TasteCheckTrigger.OnDemand });

    const gateOutputs = [1, 2, 3, 4].map(() => answerCodexTurnEnd(stopPayload(fixture.repoDir), fixture.deps, HostId.Codex));

    expect((JSON.parse(gateOutputs[0]) as { reason: string }).reason).toContain("Open a design doc with the problem");
    expect((JSON.parse(gateOutputs[2]) as { reason: string }).reason).toContain("(hold 3 of 3)");
    expect(gateOutputs[3]).toBe("{}");
  });

  it("lets a turn that changed artifacts end when no taste rows are stored", () => {
    const fixture = createTasteCheckFixture();
    fs.rmSync(path.join(fixture.dataDir, "taste", "profile.json"));
    writeTouchedFile(fixture, "docs/design.md", "# Design");

    expect(answerCodexTurnEnd(stopPayload(fixture.repoDir), fixture.deps, HostId.Codex)).toBe("{}");
  });

  it("lets the turn end once nothing waits and nothing stands", () => {
    const fixture = createTasteCheckFixture();
    const sessionPaths = getTasteCheckSessionPaths(fixture.dataDir, FIXTURE_SESSION_ID);
    writeTasteCheckLedger(sessionPaths, readTasteCheckLedger(sessionPaths, FIXTURE_SESSION_ID, new Date(fixture.clock.nowMs).toISOString()));

    expect(answerCodexTurnEnd(stopPayload(fixture.repoDir), fixture.deps, HostId.Codex)).toBe("{}");
  });
});

describe("the check's text", () => {
  const finding: ITasteCheckFinding = {
    findingId: "tf_0123abcd",
    artifactRef: "/repo/docs/design.md",
    preferenceId: "tp_000000000001",
    disciplineId: TasteDiscipline.Writing,
    outcome: TasteApplicationOutcome.Violated,
    shows: "opens with background",
    statement: "Open a design doc with the problem",
    contentHash: "hash",
    isAdvisory: false,
    judgedAt: "2026-12-14T12:00:00.000Z",
  };

  it("reads only the kept lines naming an open finding with a known reason", () => {
    const kept = parseKeptViolations(
      [
        "Kept tf_0123abcd (session-instruction): the user asked for background first",
        "Kept tf_99999999 (not-a-violation): unknown finding",
        "Kept tf_0123abcd (because): unknown reason",
      ].join("\n"),
      new Set(["tf_0123abcd"]),
    );

    expect(kept).toEqual([{ findingId: "tf_0123abcd", reason: TasteKeptViolationReason.SessionInstruction, note: "the user asked for background first" }]);
  });

  it("names each standing violation with its path relative to the working directory", () => {
    const checkText = renderTasteCheckText({
      standingViolations: [finding],
      advisoryFindings: [],
      uncheckedNotes: [],
      blockCount: 2,
      fixedCount: 1,
      keptCount: 0,
      judgedArtifactCount: 1,
      cwd: path.resolve("/repo"),
      customDisciplines: [],
      isSummaryWanted: false,
    });

    expect(checkText).toContain("1 taste violation stands in what you made (hold 2 of 3); 1 fixed since the last check.");
    expect(checkText).toContain(`- tf_0123abcd · ${path.join("docs", "design.md")} · Writing [tp_000000000001]: Open a design doc with the problem — shows: opens with background`);
  });

  it("says nothing when nothing stands, unless the tool asked", () => {
    const emptyParts = {
      standingViolations: [],
      advisoryFindings: [],
      uncheckedNotes: [],
      blockCount: 0,
      fixedCount: 0,
      keptCount: 0,
      judgedArtifactCount: 2,
      customDisciplines: [],
      isSummaryWanted: false,
    };

    expect(renderTasteCheckText(emptyParts)).toBe("");
    expect(renderTasteCheckText({ ...emptyParts, isSummaryWanted: true })).toContain("2 artifacts judged; no violation stands");
  });
});
