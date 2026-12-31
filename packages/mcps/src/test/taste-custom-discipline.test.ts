/** Custom taste disciplines: definitions, the profile rows filed under them, the readable copy and the local tools. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const dataDirectory = vi.hoisted(() => ({ path: "" }));

vi.mock("../shared/data-dir.js", () => ({ getDataDir: () => dataDirectory.path }));

vi.mock("../shared/config.js", () => ({
  getConfig: () => ({
    logLevel: "silent",
    serverName: "test",
    serverVersion: "0.0.0",
    e2e: { promptServiceBaseUrl: "http://test.invalid", requestTimeoutMs: 1000, workflowTimeoutMs: 1000 },
  }),
}));

vi.mock("../shared/logger.js", () => {
  const noop = () => undefined;
  const fakeLogger = { info: noop, warn: noop, error: noop, debug: noop, verbose: noop, silly: noop, child: () => fakeLogger };
  return { getLogger: () => fakeLogger, createChildLogger: () => fakeLogger, resetLogger: noop };
});

import { allLocalQaTools } from "../mcp/tools/local/index.js";
import { TASTE_CUSTOM_DISCIPLINE_ID_PATTERN } from "../shared/taste-profile/constants.js";
import {
  createTasteCustomDisciplineId,
  findMatchingTasteDisciplineName,
  listTasteDisciplineHeadings,
  resolveTasteDisciplineLabel,
} from "../shared/taste-profile/taste-custom-discipline.js";
import { readTasteCustomDisciplineFile } from "../shared/taste-profile/taste-custom-discipline-store.js";
import { filterTasteProfileByDisciplines } from "../shared/taste-profile/taste-discipline-filter.js";
import { getTasteCustomDisciplinesPath, getTasteProfileViewPath } from "../shared/taste-profile/taste-paths.js";
import {
  createLocalTasteCustomDiscipline,
  deleteLocalTasteCustomDiscipline,
  describeTasteWriteRefusal,
  editLocalTasteCustomDiscipline,
  getLocalTasteProfileOverview,
  listLocalTasteCustomDisciplines,
  planLocalTasteProfileWrite,
  readLocalJoinedTasteProfile,
  readLocalTasteProfile,
  setLocalTasteProfileSections,
} from "../shared/taste-profile/taste-profile-service.js";
import { readStoredTaste } from "../shared/taste-profile/taste-profile-store.js";
import { listTasteSignals } from "../shared/taste-profile/taste-signal-journal.js";
import {
  TasteCategory,
  TasteCustomDisciplineRefusalReason,
  TasteDiscipline,
  TasteProfileWriteError,
  TasteSignalKind,
  TasteSubject,
  type ITasteCustomDiscipline,
  type ITasteJoinedPreference,
  type TasteDisciplineId,
} from "../shared/taste-profile/types.js";

const SLIDE_DECKS_COVERS = "presentation slides: layout, text density, typography, chart style, narrative order";

function buildPreference(statement: string, discipline: TasteDisciplineId): ITasteJoinedPreference {
  return {
    subject: TasteSubject.Product,
    statement: statement,
    appliesWhen: "any work",
    evidence: [{ kind: TasteSignalKind.ReviewComment, excerpt: statement, recordedAt: "2026-12-01T00:00:00.000Z" }],
    category: TasteCategory.VisualDesign,
    discipline: discipline,
    signalCount: 2,
    lastSeenAt: "2026-12-01T00:00:00.000Z",
  };
}

function createSlideDecks(): ITasteCustomDiscipline {
  const disciplineChange = createLocalTasteCustomDiscipline("Slide decks", SLIDE_DECKS_COVERS);
  return disciplineChange.customDiscipline!;
}

async function runTasteTool(toolName: string, input: Record<string, unknown>) {
  const tasteTool = allLocalQaTools.find((tool) => tool.name === toolName);
  const toolResult = await tasteTool!.execute({ input: input, correlationId: "test" });
  return { content: toolResult.content, isError: toolResult.isError };
}

beforeEach(() => {
  dataDirectory.path = fs.mkdtempSync(path.join(os.tmpdir(), "taste-custom-discipline-"));
});

afterEach(() => {
  fs.rmSync(dataDirectory.path, { recursive: true, force: true });
});

describe("custom discipline rules", () => {
  it("draws a td_ id again while it collides with a stored one", () => {
    const drawnHex = ["4f1c2a9b7e03", "4f1c2a9b7e03", "0123456789ab"];
    const disciplineId = createTasteCustomDisciplineId(new Set(["td_4f1c2a9b7e03"]), () => drawnHex.shift()!);

    expect(disciplineId).toBe("td_0123456789ab");
    expect(createTasteCustomDisciplineId(new Set())).toMatch(TASTE_CUSTOM_DISCIPLINE_ID_PATTERN);
  });

  it("matches a name against built-in labels, values and custom names, ignoring case and spacing", () => {
    const slideDecks: ITasteCustomDiscipline = {
      id: "td_4f1c2a9b7e03",
      name: "Slide decks",
      coversLine: SLIDE_DECKS_COVERS,
      createdAt: "2026-12-18T00:00:00.000Z",
      updatedAt: "2026-12-18T00:00:00.000Z",
    };

    expect(findMatchingTasteDisciplineName("web ui", [])).toBe("Web UI");
    expect(findMatchingTasteDisciplineName("VIDEOEDITING", [])).toBe("VideoEditing");
    expect(findMatchingTasteDisciplineName("  slide   DECKS ", [slideDecks])).toBe("Slide decks");
    expect(findMatchingTasteDisciplineName("Slide decks", [slideDecks], slideDecks.id)).toBeUndefined();
    expect(findMatchingTasteDisciplineName("Podcast audio", [slideDecks])).toBeUndefined();
  });

  it("refuses a new custom discipline named Writing, the built-in for documents, ignoring case", () => {
    expect(findMatchingTasteDisciplineName("writing", [])).toBe("Writing");
  });

  it("orders headings built-ins, then custom by name, then undefined ids, then General", () => {
    const customDisciplines = [
      { id: "td_00000000000b", name: "slide decks", coversLine: "s", createdAt: "", updatedAt: "" },
      { id: "td_00000000000a", name: "Podcast audio", coversLine: "p", createdAt: "", updatedAt: "" },
    ];
    const headingLabels = listTasteDisciplineHeadings(customDisciplines, ["td_ffffffffffff", TasteDiscipline.WebUi]).map(
      ([, disciplineLabel]) => disciplineLabel,
    );

    expect(headingLabels).toEqual([
      "Web UI",
      "Mobile app",
      "Video editing",
      "Image generation",
      "Code",
      "Email",
      "Writing",
      "Podcast audio",
      "slide decks",
      "td_ffffffffffff",
      "General",
    ]);
    expect(resolveTasteDisciplineLabel("td_00000000000a", customDisciplines)).toBe("Podcast audio");
    expect(resolveTasteDisciplineLabel(TasteDiscipline.Code, customDisciplines)).toBe("Code");
  });
});

describe("custom discipline definitions", () => {
  it("creates a definition with a fixed id and both times, listed and shown in profile.md", () => {
    const slideDecks = createSlideDecks();

    expect(slideDecks.id).toMatch(TASTE_CUSTOM_DISCIPLINE_ID_PATTERN);
    expect(slideDecks.createdAt).toBe(slideDecks.updatedAt);
    expect(listLocalTasteCustomDisciplines()).toEqual([slideDecks]);
    expect(getLocalTasteProfileOverview().customDisciplines).toEqual([slideDecks]);
    expect(fs.readFileSync(getTasteProfileViewPath(), "utf-8")).toContain(
      `- Slide decks (${slideDecks.id}): ${SLIDE_DECKS_COVERS}`,
    );
  });

  it("refuses a duplicate name and stores nothing", () => {
    createSlideDecks();
    const storedBefore = fs.readFileSync(getTasteCustomDisciplinesPath(), "utf-8");

    const builtInClash = createLocalTasteCustomDiscipline("email", "anything");
    const customClash = createLocalTasteCustomDiscipline("SLIDE DECKS", "anything");

    expect(builtInClash.refusalReason).toBe(TasteCustomDisciplineRefusalReason.DuplicateName);
    expect(customClash.refusalReason).toBe(TasteCustomDisciplineRefusalReason.DuplicateName);
    expect(customClash.message).toContain('"Slide decks"');
    expect(fs.readFileSync(getTasteCustomDisciplinesPath(), "utf-8")).toBe(storedBefore);
  });

  it("allows any number of custom disciplines", () => {
    for (let disciplineIndex = 0; disciplineIndex < 12; disciplineIndex += 1) {
      expect(createLocalTasteCustomDiscipline(`Kind ${disciplineIndex}`, "work").customDiscipline).toBeDefined();
    }
    expect(listLocalTasteCustomDisciplines()).toHaveLength(12);
  });

  it("renames without moving the id or a preference, and moves updatedAt only on a change", async () => {
    const slideDecks = createSlideDecks();
    setLocalTasteProfileSections({
      userSection: { preferences: [buildPreference("Slides: one idea each", slideDecks.id)], distilledAt: "2026-12-02T00:00:00.000Z" },
    });
    const rowsBefore = readLocalTasteProfile().userSection!.preferences;

    expect(editLocalTasteCustomDiscipline(slideDecks.id, { name: "Slide decks" }).customDiscipline!.updatedAt).toBe(
      slideDecks.updatedAt,
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
    const renamed = editLocalTasteCustomDiscipline(slideDecks.id, { name: "Presentations" }).customDiscipline!;

    expect(renamed.id).toBe(slideDecks.id);
    expect(renamed.coversLine).toBe(SLIDE_DECKS_COVERS);
    expect(renamed.createdAt).toBe(slideDecks.createdAt);
    expect(Date.parse(renamed.updatedAt)).toBeGreaterThan(Date.parse(slideDecks.updatedAt));
    expect(readLocalTasteProfile().userSection!.preferences).toEqual(rowsBefore);
    expect(fs.readFileSync(getTasteProfileViewPath(), "utf-8")).toContain("### Presentations");
  });

  it("refuses a rename to another discipline's name and an unknown id", () => {
    const slideDecks = createSlideDecks();
    createLocalTasteCustomDiscipline("Podcast audio", "episodes");

    expect(editLocalTasteCustomDiscipline(slideDecks.id, { name: "podcast AUDIO" }).refusalReason).toBe(
      TasteCustomDisciplineRefusalReason.DuplicateName,
    );
    expect(editLocalTasteCustomDiscipline("td_ffffffffffff", { name: "x" }).refusalReason).toBe(
      TasteCustomDisciplineRefusalReason.UnknownDiscipline,
    );
    expect(listLocalTasteCustomDisciplines().find((stored) => stored.id === slideDecks.id)!.name).toBe("Slide decks");
  });

  it("deletes a discipline's rows and context entries in every section, then the definition", () => {
    const slideDecks = createSlideDecks();
    setLocalTasteProfileSections({
      userSection: {
        preferences: [buildPreference("Slides: one idea each", slideDecks.id), buildPreference("Buttons: icon + text", TasteDiscipline.WebUi)],
        distilledAt: "2026-12-02T00:00:00.000Z",
      },
      projectSections: {
        p1: { preferences: [buildPreference("Charts: label axes", slideDecks.id)], distilledAt: "2026-12-02T00:00:00.000Z" },
        p2: { preferences: [buildPreference("Code: types own file", TasteDiscipline.Code)], distilledAt: "2026-12-02T00:00:00.000Z" },
      },
    });
    const untouchedProject = readStoredTaste().tasteProfile.projectSections.p2;

    const deletion = deleteLocalTasteCustomDiscipline(slideDecks.id);

    expect(deletion.removedPreferenceCount).toBe(2);
    const storedTaste = readStoredTaste();
    expect(storedTaste.tasteProfile.userSection!.preferences.map((row) => row.statement)).toEqual(["Buttons: icon + text"]);
    expect(storedTaste.tasteProfile.projectSections.p1.preferences).toEqual([]);
    expect(Object.keys(storedTaste.tasteContext.projectSections.p1)).toEqual([]);
    expect(Object.keys(storedTaste.tasteContext.userSection!)).toHaveLength(1);
    expect(storedTaste.tasteProfile.projectSections.p2).toEqual(untouchedProject);
    expect(readTasteCustomDisciplineFile().customDisciplines).toEqual([]);
    expect(deleteLocalTasteCustomDiscipline(slideDecks.id).refusalReason).toBe(
      TasteCustomDisciplineRefusalReason.UnknownDiscipline,
    );
  });
});

describe("preferences in a custom discipline", () => {
  it("are written as rows, read with General only, and shown under their heading before General", () => {
    const slideDecks = createSlideDecks();
    setLocalTasteProfileSections({
      userSection: {
        preferences: [
          buildPreference("Slides: one idea each", slideDecks.id),
          buildPreference("Buttons: icon + text", TasteDiscipline.WebUi),
          buildPreference("Ban the word synergy", TasteDiscipline.General),
          buildPreference("Code: types own file", TasteDiscipline.Code),
        ],
        distilledAt: "2026-12-02T00:00:00.000Z",
      },
    });

    const servedStatements = filterTasteProfileByDisciplines(readLocalTasteProfile(), [slideDecks.id]).userSection!.preferences.map(
      (row) => row.statement,
    );
    expect(servedStatements).toEqual(["Slides: one idea each", "Ban the word synergy"]);

    const viewText = fs.readFileSync(getTasteProfileViewPath(), "utf-8");
    const headingOrder = ["### Web UI", "### Code", "### Slide decks", "### General"].map((heading) => viewText.indexOf(heading));
    expect(headingOrder.every((headingIndex) => headingIndex >= 0)).toBe(true);
    expect([...headingOrder].sort((left, right) => left - right)).toEqual(headingOrder);
  });

  it("refuses a write naming a td_ id no definition holds, and writes nothing", () => {
    const writePlan = planLocalTasteProfileWrite({
      userSection: { preferences: [buildPreference("Slides: one idea each", "td_ffffffffffff")], distilledAt: "2026-12-02T00:00:00.000Z" },
    });

    expect(writePlan.unknownDisciplineIds).toEqual(["td_ffffffffffff"]);
    expect(describeTasteWriteRefusal(writePlan)?.error).toBe(TasteProfileWriteError.UnknownDiscipline);
  });

  it("moves a row's updatedAt when a build re-files it into a custom discipline, keeping its id and support", async () => {
    setLocalTasteProfileSections({
      userSection: { preferences: [buildPreference("Slides: one idea each", TasteDiscipline.WebUi)], distilledAt: "2026-12-02T00:00:00.000Z" },
    });
    const storedRow = readLocalJoinedTasteProfile().userSection!.preferences[0];
    const slideDecks = createSlideDecks();
    await new Promise((resolve) => setTimeout(resolve, 5));

    setLocalTasteProfileSections({
      userSection: {
        preferences: [{ ...storedRow, discipline: slideDecks.id }],
        distilledAt: "2026-12-03T00:00:00.000Z",
      },
    });

    const refiledRow = readLocalTasteProfile().userSection!.preferences[0];
    expect(refiledRow.id).toBe(storedRow.id);
    expect(refiledRow.discipline).toBe(slideDecks.id);
    expect(refiledRow.signalCount).toBe(storedRow.signalCount);
    expect(refiledRow.firstSeenAt).toBe(storedRow.firstSeenAt);
    expect(Date.parse(refiledRow.updatedAt!)).toBeGreaterThan(Date.parse(storedRow.updatedAt!));
  });

  it("refuses to converge a custom discipline's row with another discipline's", () => {
    const slideDecks = createSlideDecks();
    setLocalTasteProfileSections({
      userSection: {
        preferences: [buildPreference("Slides: one idea each", slideDecks.id), buildPreference("Pages: one idea each", TasteDiscipline.WebUi)],
        distilledAt: "2026-12-02T00:00:00.000Z",
      },
    });
    const [slideRow, webRow] = readLocalJoinedTasteProfile().userSection!.preferences;

    const writePlan = planLocalTasteProfileWrite(
      { userSection: { preferences: [slideRow], distilledAt: "2026-12-03T00:00:00.000Z" } },
      { retiredPreferenceIds: [], mergedPreferences: [{ preferenceId: webRow.id!, intoPreferenceId: slideRow.id! }] },
    );

    expect(describeTasteWriteRefusal(writePlan)?.error).toBe(TasteProfileWriteError.FoldRefused);
  });
});

describe("custom discipline tools", () => {
  it("create, list, rename and delete through the local tools", async () => {
    const created = await runTasteTool("muggle-local-taste-discipline-create", { name: "Slide decks", coversLine: SLIDE_DECKS_COVERS });
    const disciplineId = JSON.parse(created.content).customDiscipline.id as string;

    expect(created.isError).toBe(false);
    expect(JSON.parse((await runTasteTool("muggle-local-taste-discipline-list", {})).content).customDisciplines).toHaveLength(1);
    expect((await runTasteTool("muggle-local-taste-discipline-create", { name: "slide decks", coversLine: "x" })).isError).toBe(true);
    const renamed = await runTasteTool("muggle-local-taste-discipline-rename", { disciplineId: disciplineId, name: "Decks" });
    expect(JSON.parse(renamed.content).customDiscipline.name).toBe("Decks");
    const deleted = await runTasteTool("muggle-local-taste-discipline-delete", { disciplineId: disciplineId });
    expect(JSON.parse(deleted.content).removedPreferenceCount).toBe(0);
    expect(listLocalTasteCustomDisciplines()).toEqual([]);
  });

  it("refuses a name past 32 characters or a rename that changes nothing named", async () => {
    await expect(
      runTasteTool("muggle-local-taste-discipline-create", { name: "x".repeat(33), coversLine: "work" }),
    ).rejects.toThrow();
    await expect(runTasteTool("muggle-local-taste-discipline-rename", { disciplineId: "td_4f1c2a9b7e03" })).rejects.toThrow();
  });

  it("records a signal under a defined custom discipline and refuses an undefined one", async () => {
    const slideDecks = createSlideDecks();

    const recorded = await runTasteTool("muggle-local-taste-signal-append", {
      kind: TasteSignalKind.ReviewComment,
      discipline: slideDecks.id,
      text: "keep one idea per slide",
    });
    const refused = await runTasteTool("muggle-local-taste-signal-append", {
      kind: TasteSignalKind.ReviewComment,
      discipline: "td_ffffffffffff",
      text: "keep one idea per slide",
    });

    expect(recorded.isError).toBe(false);
    expect(refused.isError).toBe(true);
    expect(listTasteSignals().map((signal) => signal.discipline)).toEqual([slideDecks.id]);
  });

  it("serves a custom discipline plus General from the get tool", async () => {
    const slideDecks = createSlideDecks();
    setLocalTasteProfileSections({
      userSection: {
        preferences: [buildPreference("Slides: one idea each", slideDecks.id), buildPreference("Buttons: icon + text", TasteDiscipline.WebUi)],
        distilledAt: "2026-12-02T00:00:00.000Z",
      },
    });

    const answer = JSON.parse((await runTasteTool("muggle-local-taste-profile-get", { disciplines: [slideDecks.id] })).content);

    expect(answer.customDisciplines.map((customDiscipline: ITasteCustomDiscipline) => customDiscipline.id)).toEqual([slideDecks.id]);
    expect(answer.profile.userSection.preferences.map((row: { statement: string }) => row.statement)).toEqual([
      "Slides: one idea each",
    ]);
  });
});
