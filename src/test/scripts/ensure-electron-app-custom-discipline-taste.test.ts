import { describe, it, expect, vi } from "vitest";

import {
  isBashAvailable,
  makeWarmHookHome,
  runEnsureElectronAppHook,
  writeMuggleDataFile,
} from "./ensure-electron-app-hook-harness.js";

// Each case spawns bash plus a node child; contention on a shared runner takes seconds.
vi.setConfig({ testTimeout: 180_000 });

const CUSTOM_DISCIPLINE_RULE_MARKER = "Custom taste disciplines: before you make, revise or judge work";
const DISCIPLINES_PATH = "taste/disciplines.json";

function runHookWithDisciplines(disciplineFile: unknown): string {
  const home = makeWarmHookHome();
  if (disciplineFile !== undefined) {
    writeMuggleDataFile(home, DISCIPLINES_PATH, disciplineFile);
  }
  return runEnsureElectronAppHook(home);
}

describe.skipIf(!isBashAvailable)("ensure-electron-app.sh custom discipline taste", () => {
  it("carries nothing more in a session with no custom discipline", () => {
    expect(runHookWithDisciplines(undefined)).not.toContain(CUSTOM_DISCIPLINE_RULE_MARKER);
    expect(runHookWithDisciplines({ customDisciplines: [] })).not.toContain(CUSTOM_DISCIPLINE_RULE_MARKER);
  });

  it("carries the reader rule with each custom discipline's name, id and covers line", () => {
    const context = runHookWithDisciplines({
      customDisciplines: [
        {
          id: "td_4f1c2a9b7e03",
          name: "Slide decks",
          coversLine: "presentation slides: layout, text density, chart style",
          createdAt: "2026-12-18T00:00:00.000Z",
          updatedAt: "2026-12-18T00:00:00.000Z",
        },
        { id: "td_000000000001", name: "Broken definition" },
      ],
    });

    expect(context).toContain(CUSTOM_DISCIPLINE_RULE_MARKER);
    expect(context).toContain("- Slide decks [td_4f1c2a9b7e03]: presentation slides: layout, text density, chart style");
    expect(context).toContain("muggle-local-taste-application-record (consumer CodingAgent, outcome Applied)");
    expect(context).not.toContain("Broken definition");
  });
});
