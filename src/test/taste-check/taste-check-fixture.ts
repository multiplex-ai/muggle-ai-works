/**
 * A throwaway Muggle home with a taste profile, a repository and fake machine dependencies for the artifact check.
 */

import * as fs from "fs";
import * as os from "os";
import * as path from "path";

import { HostId } from "../../../packages/mcps/src/shared/hosts/types.js";
import { TasteDiscipline, TasteSubject } from "../../../packages/mcps/src/shared/taste-profile/types.js";
import { appendTasteCheckEvents, setTasteCheckMarker } from "../../taste-check/check-ledger-store.js";
import { getTasteCheckSessionPaths } from "../../taste-check/check-paths.js";
import { runTasteCheck } from "../../taste-check/check-run.js";
import {
  TasteArtifactSource,
  TasteCheckTrigger,
  type ITasteCheckDeps,
  type ITasteCheckOutcome,
  type ITasteCheckRequest,
  type ITasteJudgeQuery,
} from "../../taste-check/types.js";

/** The fixture's rows by role. */
export const FIXTURE_ROW_IDS = {
  writing: "tp_000000000001",
  general: "tp_000000000002",
  wayOfWorking: "tp_000000000003",
  code: "tp_000000000004",
  webUi: "tp_000000000005",
  custom: "tp_000000000006",
} as const;

/** The fixture's custom discipline. */
export const FIXTURE_CUSTOM_DISCIPLINE_ID = "td_4f1c2a9b7e03";

/** The session every fixture check runs as. */
export const FIXTURE_SESSION_ID = "session-1";

const FIXTURE_TIME = "2026-12-01T00:00:00.000Z";

function row(id: string, discipline: string, statement: string, subject: TasteSubject = TasteSubject.Text): Record<string, unknown> {
  return {
    id: id,
    subject: subject,
    statement: statement,
    appliesWhen: "any work",
    category: "Content",
    discipline: discipline,
    signalCount: 1,
    lastSeenAt: FIXTURE_TIME,
    firstSeenAt: FIXTURE_TIME,
    updatedAt: FIXTURE_TIME,
  };
}

function entry(preferenceId: string): Record<string, unknown> {
  return {
    preferenceId: preferenceId,
    context: `Context of ${preferenceId}`,
    examples: { follows: `follows ${preferenceId}`, breaks: `breaks ${preferenceId}` },
    evidence: [],
    signalRefs: [],
    createdAt: FIXTURE_TIME,
    updatedAt: FIXTURE_TIME,
  };
}

/** One judge answer per call, in order; each call's query is kept. */
export interface IFakeJudge {
  answers: (unknown[] | undefined)[];
  queries: ITasteJudgeQuery[];
}

/** A fixture home, its repository and the dependencies a check runs with. */
export interface ITasteCheckFixture {
  dataDir: string;
  repoDir: string;
  judge: IFakeJudge;
  deps: ITasteCheckDeps;
  clock: { nowMs: number };
  usage: { isNearLimit: boolean };
}

/**
 * Store the fixture's taste in a Muggle home: its rows, their context entries and its custom discipline.
 * @param dataDir - The home's `.muggle-ai` directory.
 */
export function writeFixtureTasteProfile(dataDir: string): void {
  fs.mkdirSync(path.join(dataDir, "taste"), { recursive: true });
  const rows = [
    row(FIXTURE_ROW_IDS.writing, TasteDiscipline.Writing, "Open a design doc with the problem"),
    row(FIXTURE_ROW_IDS.general, TasteDiscipline.General, "Name the thing, not this or that"),
    row(FIXTURE_ROW_IDS.wayOfWorking, TasteDiscipline.General, "Open a design PR before code", TasteSubject.WayOfWorking),
    row(FIXTURE_ROW_IDS.code, TasteDiscipline.Code, "Doc-comment every export"),
    row(FIXTURE_ROW_IDS.webUi, TasteDiscipline.WebUi, "Buttons pair an icon with text", TasteSubject.Product),
    row(FIXTURE_ROW_IDS.custom, FIXTURE_CUSTOM_DISCIPLINE_ID, "One idea per slide"),
  ];
  const section = { distilledAt: FIXTURE_TIME, createdAt: FIXTURE_TIME, updatedAt: FIXTURE_TIME, preferences: rows };
  fs.writeFileSync(path.join(dataDir, "taste", "profile.json"), JSON.stringify({ userSection: section, projectSections: {} }));
  fs.writeFileSync(
    path.join(dataDir, "taste", "context.json"),
    JSON.stringify({ userSection: Object.fromEntries(Object.values(FIXTURE_ROW_IDS).map((id) => [id, entry(id)])), projectSections: {} }),
  );
  fs.writeFileSync(
    path.join(dataDir, "taste", "disciplines.json"),
    JSON.stringify({
      customDisciplines: [
        { id: FIXTURE_CUSTOM_DISCIPLINE_ID, name: "Slide decks", coversLine: "presentation slides", createdAt: FIXTURE_TIME, updatedAt: FIXTURE_TIME },
      ],
    }),
  );
}

/**
 * A fresh home holding the fixture profile, and a repository beside it.
 * @returns The fixture.
 */
export function createTasteCheckFixture(): ITasteCheckFixture {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "taste-check-"));
  const dataDir = path.join(rootDir, ".muggle-ai");
  const repoDir = path.join(rootDir, "repo");
  fs.mkdirSync(repoDir, { recursive: true });
  writeFixtureTasteProfile(dataDir);
  const judge: IFakeJudge = { answers: [], queries: [] };
  const clock = { nowMs: Date.parse("2026-12-14T12:00:00.000Z") };
  const usage = { isNearLimit: false };
  return {
    dataDir: dataDir,
    repoDir: repoDir,
    judge: judge,
    clock: clock,
    usage: usage,
    deps: {
      dataDir: dataDir,
      nowMs: () => clock.nowMs,
      isUsageNearLimit: () => usage.isNearLimit,
      askJudge: (query) => {
        judge.queries.push(query);
        return judge.answers.shift();
      },
      resolveProjectId: () => undefined,
      // No path is ignored, and no repository is there for the change set.
      runCommand: () => ({ status: 1, stdout: "" }),
    },
  };
}

/**
 * Write a file in the fixture repository and journal the file tool's touch of it, marking a check due as the hook does.
 * @param fixture - The fixture.
 * @param relativePath - Path inside the repository.
 * @param fileText - Its contents.
 * @param touchedAtMs - When it was touched; the fixture clock by default.
 * @returns Its absolute path.
 */
export function writeTouchedFile(fixture: ITasteCheckFixture, relativePath: string, fileText: string | Buffer, touchedAtMs?: number): string {
  const filePath = path.join(fixture.repoDir, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, fileText);
  const sessionPaths = getTasteCheckSessionPaths(fixture.dataDir, FIXTURE_SESSION_ID);
  appendTasteCheckEvents(sessionPaths, [
    {
      source: TasteArtifactSource.FileTool,
      path: filePath,
      cwd: fixture.repoDir,
      at: Math.floor((touchedAtMs ?? fixture.clock.nowMs) / 1_000),
    },
  ]);
  setTasteCheckMarker(sessionPaths.pendingPath, true);
  return filePath;
}

/**
 * Run one check of the fixture session.
 * @param fixture - The fixture.
 * @param fields - Request fields beside the session and host.
 * @returns What it ended with.
 */
export function runFixtureCheck(fixture: ITasteCheckFixture, fields: Partial<ITasteCheckRequest> = {}): ITasteCheckOutcome {
  return runTasteCheck(
    { sessionId: FIXTURE_SESSION_ID, trigger: TasteCheckTrigger.TurnEnd, cwd: fixture.repoDir, host: HostId.ClaudeCode, ...fields },
    fixture.deps,
  );
}

/**
 * A judge answer for one artifact.
 * @param artifactRef - The artifact.
 * @param disciplineId - The discipline it was judged as.
 * @param findings - Preference id and outcome pairs.
 * @returns The raw answer list.
 */
export function judgeAnswer(artifactRef: string, disciplineId: string, findings: [string, string][]): unknown[] {
  return [
    {
      artifactRef: artifactRef,
      disciplineId: disciplineId,
      findings: findings.map(([preferenceId, outcome]) => ({ preferenceId: preferenceId, outcome: outcome, shows: `shows ${preferenceId}` })),
    },
  ];
}

/**
 * A confirmation answer, one verdict per violation in the order sent.
 * @param outcomes - The verdicts.
 * @returns The raw answer list.
 */
export function confirmAnswer(outcomes: string[]): unknown[] {
  return outcomes.map((outcome, findingIndex) => ({ findingKey: String(findingIndex), outcome: outcome, shows: `confirmed ${findingIndex}` }));
}
