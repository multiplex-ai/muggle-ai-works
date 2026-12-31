import * as fs from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { TasteApplicationOutcome } from "../../../packages/mcps/src/shared/taste-profile/effect/types.js";
import { TasteDiscipline } from "../../../packages/mcps/src/shared/taste-profile/types.js";
import { loadTasteEvalSuites } from "../src/scenario-loader.js";
import { TasteEvalShapeKind, TasteEvalTrigger, type ITasteEvalPicture, type ITasteEvalScenario, type ITasteEvalSuite } from "../src/types.js";

const writingScenario: ITasteEvalScenario = {
  name: "design-doc",
  description: "A design doc that opens with history.",
  rows: [
    { id: "tp_00000000000a", discipline: TasteDiscipline.Writing, statement: "Open with the problem", appliesWhen: "design docs", context: "c" },
    { id: "tp_00000000000b", discipline: TasteDiscipline.Writing, statement: "One idea per slide", appliesWhen: "decks", context: "c" },
  ],
  artifact: { trigger: TasteEvalTrigger.FileTool, path: "docs/design.md", text: "# Design" },
  expect: { outcomes: { tp_00000000000a: TasteApplicationOutcome.Violated }, outOfScope: ["tp_00000000000b"], showsMentions: { tp_00000000000a: ["history"] } },
};

function writeSuites(suites: Record<string, ITasteEvalSuite>): string {
  const scenariosDir = join(fs.mkdtempSync(join(os.tmpdir(), "taste-eval-loader-")), "scenarios");
  fs.mkdirSync(scenariosDir, { recursive: true });
  for (const [fileName, suite] of Object.entries(suites)) fs.writeFileSync(join(scenariosDir, fileName), JSON.stringify(suite));
  fs.writeFileSync(join(scenariosDir, "Writing.results.json"), "{}");
  return scenariosDir;
}

const banner: ITasteEvalPicture = {
  width: 1200,
  height: 630,
  background: "0x1b2a4a",
  shapes: [{ kind: TasteEvalShapeKind.Text, x: 4, y: 214, color: "white", text: "Launch week", size: 116, isBold: true }],
};

const withScenario = (fields: Partial<ITasteEvalScenario>): ITasteEvalSuite => ({ discipline: TasteDiscipline.Writing, scenarios: [{ ...writingScenario, ...fields }] });

describe("the taste-check eval's suites", () => {
  it("loads each discipline's file, skipping results, and narrows to the disciplines and scenario asked for", () => {
    const scenariosDir = writeSuites({
      "Writing.json": { discipline: TasteDiscipline.Writing, scenarios: [writingScenario, { ...writingScenario, name: "second" }] },
      "Code.json": { discipline: TasteDiscipline.Code, scenarios: [{ ...writingScenario, artifact: { ...writingScenario.artifact, path: "src/a.ts" } }] },
    });

    expect(loadTasteEvalSuites(scenariosDir, []).map((loaded) => loaded.suite.discipline)).toEqual([TasteDiscipline.Code, TasteDiscipline.Writing]);
    expect(loadTasteEvalSuites(scenariosDir, ["writing"], "second").map((loaded) => loaded.suite.scenarios.map((scenario) => scenario.name))).toEqual([["second"]]);
    expect(loadTasteEvalSuites(join(scenariosDir, "absent"), [])).toEqual([]);
  });

  it.each([
    ["a row the expectation names twice", withScenario({ expect: { ...writingScenario.expect, outOfScope: ["tp_00000000000b", "tp_00000000000a"] } }), "named once"],
    ["a row the expectation leaves out", withScenario({ expect: { ...writingScenario.expect, outOfScope: [] } }), "tp_00000000000b must be named once"],
    ["anchor words for a row not expected violated", withScenario({ expect: { ...writingScenario.expect, showsMentions: { tp_00000000000b: ["x"] } } }), "not expected Violated"],
    ["an artifact with neither text nor picture", withScenario({ artifact: { trigger: TasteEvalTrigger.FileTool, path: "docs/a.md" } }), "exactly one of text or picture"],
    ["a picture drawn into a file that is no image", withScenario({ artifact: { trigger: TasteEvalTrigger.FileTool, path: "a.md", picture: banner } }), "which is no image or video"],
    ["a video with no length", withScenario({ artifact: { trigger: TasteEvalTrigger.FileTool, path: "out/a.mp4", picture: banner } }), "needs its durationSeconds"],
    [
      "a box with no size",
      withScenario({ artifact: { trigger: TasteEvalTrigger.LocalRun, screens: [{ ...banner, shapes: [{ kind: TasteEvalShapeKind.Box, x: 0, y: 0, color: "white" }] }] } }),
      "screen 1 shape 1: a Box needs a width and a height",
    ],
    [
      "a row id the profile store would replace",
      withScenario({
        rows: [{ ...writingScenario.rows[0], id: "tp_problem" }, writingScenario.rows[1]],
        expect: { ...writingScenario.expect, outcomes: { tp_problem: TasteApplicationOutcome.Violated }, showsMentions: {} },
      }),
      "row id tp_problem is not tp_ plus 12 lowercase hex characters",
    ],
  ])("rejects %s", (_label, suite, message) => {
    expect(() => loadTasteEvalSuites(writeSuites({ "Writing.json": suite }), [])).toThrow(message);
  });

  it("rejects a file named for another discipline, and a General scenario that names no discipline to ride on", () => {
    expect(() => loadTasteEvalSuites(writeSuites({ "Email.json": withScenario({}) }), [])).toThrow("name it Writing.json");
    expect(() => loadTasteEvalSuites(writeSuites({ "General.json": { discipline: TasteDiscipline.General, scenarios: [writingScenario] } }), [])).toThrow(
      "names the discipline its artifact is recorded under",
    );
  });
});
