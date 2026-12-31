import * as fs from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { TasteApplicationOutcome } from "../../../packages/mcps/src/shared/taste-profile/effect/types.js";
import { TasteDiscipline, TasteSubject } from "../../../packages/mcps/src/shared/taste-profile/types.js";
import type { ITasteCheckDeps, ITasteJudgeQuery } from "../../../src/taste-check/types.js";
import { runTasteEvalRep } from "../src/rep.js";
import {
  TasteEvalTrigger,
  type ILoadedTasteEvalSuite,
  type ITasteEvalArtifact,
  type ITasteEvalPicture,
  type ITasteEvalRow,
  type TasteEvalPictureRenderer,
} from "../src/types.js";

// Each rep spawns bash for the hooks, and a file tool's hook a Node child of it.
vi.setConfig({ testTimeout: 120_000 });

const ROWS: readonly ITasteEvalRow[] = [
  TasteDiscipline.WebUi,
  TasteDiscipline.MobileApp,
  TasteDiscipline.VideoEditing,
  TasteDiscipline.ImageGeneration,
  TasteDiscipline.Code,
  TasteDiscipline.Email,
  TasteDiscipline.Writing,
  TasteDiscipline.General,
].map((discipline, disciplineIndex) => ({
  id: `tp_${String(disciplineIndex + 1).padStart(12, "0")}`,
  discipline: discipline,
  subject: TasteSubject.Product,
  statement: `A ${discipline} rule`,
  appliesWhen: "any work",
  context: `Where the ${discipline} rule came from`,
}));

const STILL: ITasteEvalPicture = { width: 64, height: 64, background: "white", shapes: [] };

// The artifact each predefined discipline's work comes out as, made the way a session makes it.
const DISCIPLINE_ARTIFACTS: [string, TasteDiscipline, ITasteEvalArtifact][] = [
  ["source a file tool writes", TasteDiscipline.Code, { trigger: TasteEvalTrigger.FileTool, path: "src/export.ts", text: "export const rows = 1;\n" }],
  ["an email template a file tool writes", TasteDiscipline.Email, { trigger: TasteEvalTrigger.FileTool, path: "emails/launch.html", text: "<p>Hi</p>\n" }],
  ["a document a file tool writes", TasteDiscipline.Writing, { trigger: TasteEvalTrigger.FileTool, path: "docs/design.md", text: "# Design\n" }],
  [
    "a pull request description a command publishes",
    TasteDiscipline.Writing,
    { trigger: TasteEvalTrigger.Command, command: 'gh pr create --title "Add export" --body "Exports rows."', commandStdout: "https://github.com/o/r/pull/7\n" },
  ],
  [
    "a video a renderer writes as its last argument",
    TasteDiscipline.VideoEditing,
    { trigger: TasteEvalTrigger.Command, command: "npx remotion render src/index.ts Promo out/promo.mp4", path: "out/promo.mp4", picture: { ...STILL, durationSeconds: 2 } },
  ],
  [
    "an image a renderer writes as its last argument",
    TasteDiscipline.ImageGeneration,
    { trigger: TasteEvalTrigger.Command, command: "magick art/raw.png -resize 50% assets/banner.png", path: "assets/banner.png", picture: STILL },
  ],
  ["a local run's screens", TasteDiscipline.WebUi, { trigger: TasteEvalTrigger.LocalRun, screens: [STILL] }],
  [
    "app screens named to the check tool as Mobile app",
    TasteDiscipline.MobileApp,
    { trigger: TasteEvalTrigger.CheckTool, path: "screens/onboarding.png", picture: STILL, deliverableDiscipline: TasteDiscipline.MobileApp },
  ],
  [
    "General rows, judged beside a document's own",
    TasteDiscipline.General,
    { trigger: TasteEvalTrigger.FileTool, path: "docs/notes.md", text: "# Notes\n", discipline: TasteDiscipline.Writing },
  ],
];

// Stand-in bytes: the trigger needs the file, and a scripted judge never looks inside it.
const writeStandIn: TasteEvalPictureRenderer = (_picture, outputPath) => fs.writeFileSync(outputPath, "stand-in picture");

// Holds every row it is sent, and keeps each query.
function createHoldingJudge(queries: ITasteJudgeQuery[]): Partial<ITasteCheckDeps> {
  return {
    askJudge: (query) => {
      queries.push(query);
      const judgeInput = query.input as { rows: { preferenceId: string }[]; artifacts: { artifactRef: string; disciplineId: string }[] };
      return judgeInput.artifacts.map((artifact) => ({
        artifactRef: artifact.artifactRef,
        disciplineId: artifact.disciplineId,
        findings: judgeInput.rows.map((row) => ({ preferenceId: row.preferenceId, outcome: TasteApplicationOutcome.Held, shows: "follows it" })),
      }));
    },
    // No path is git-ignored, and no frame can be cut from a stand-in video.
    runCommand: () => ({ status: 1, stdout: "" }),
  };
}

describe("each predefined discipline's artifact reaches the check", () => {
  it.each(DISCIPLINE_ARTIFACTS)("%s is checked under %s", (_label, suiteDiscipline, artifact) => {
    const recordedDiscipline = artifact.discipline ?? suiteDiscipline;
    const judgedRowIds = ROWS.filter((row) => row.discipline === recordedDiscipline || row.discipline === TasteDiscipline.General).map((row) => row.id);
    const loadedSuite: ILoadedTasteEvalSuite = {
      suite: {
        discipline: suiteDiscipline,
        scenarios: [
          {
            name: "trigger",
            description: "The artifact reaches the check under its discipline.",
            rows: [...ROWS],
            artifact: artifact,
            expect: {
              outcomes: Object.fromEntries(judgedRowIds.map((rowId) => [rowId, TasteApplicationOutcome.Held])),
              outOfScope: ROWS.map((row) => row.id).filter((rowId) => !judgedRowIds.includes(rowId)),
            },
          },
        ],
      },
      filePath: join(os.tmpdir(), "scenarios", `${suiteDiscipline}.json`),
    };
    const queries: ITasteJudgeQuery[] = [];

    const repResult = runTasteEvalRep(loadedSuite, loadedSuite.suite.scenarios[0], 1, {
      checkDeps: createHoldingJudge(queries),
      renderPicture: writeStandIn,
    });

    expect(repResult.observation?.isJournaled).toBe(true);
    expect(repResult.observation?.recordedDisciplineIds).toEqual([recordedDiscipline]);
    expect(repResult.checkPerformance?.judgeCallCount).toBe(queries.length);
    if (recordedDiscipline === TasteDiscipline.VideoEditing) {
      // Frames need ffmpeg on a real render; the eval's video scenarios judge them.
      expect(repResult.observation?.uncheckedNotes.join(" ")).toContain("promo.mp4");
      return;
    }
    const judgeInput = queries[0]?.input as { rows: { preferenceId: string }[]; artifacts: { disciplineId: string }[] };
    expect(judgeInput.artifacts.map((judgedArtifact) => judgedArtifact.disciplineId)).toEqual([recordedDiscipline]);
    expect(judgeInput.rows.map((row) => row.preferenceId).sort()).toEqual([...judgedRowIds].sort());
    expect(repResult.failures).toEqual([]);
  });
});
