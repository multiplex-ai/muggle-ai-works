/** The local get and set tools: rows by default, context on request, and the set tool's refusals and convergences. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { setLocalTasteProfileSections } from "../shared/taste-profile/taste-profile-service.js";
import { getTasteBuildOverflowPath, getTasteProfilePath } from "../shared/taste-profile/taste-paths.js";
import {
  TasteCategory,
  TasteDiscipline,
  TasteSignalKind,
  type ITasteJoinedPreference,
  type ITastePreferenceRow,
} from "../shared/taste-profile/types.js";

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

function buildPreference(discipline: TasteDiscipline): ITasteJoinedPreference {
  return {
    statement: discipline,
    appliesWhen: "c",
    evidence: [{ kind: TasteSignalKind.ReviewComment, excerpt: "e", recordedAt: "2026-11-01T00:00:00.000Z" }],
    category: TasteCategory.Naming,
    discipline: discipline,
    signalCount: 1,
    lastSeenAt: "2026-11-01T00:00:00.000Z",
  };
}

async function runTasteTool(toolName: string, input: Record<string, unknown>) {
  const tasteTool = allLocalQaTools.find((tool) => tool.name === toolName);
  const toolResult = await tasteTool!.execute({ input: input, correlationId: "test" });
  return { response: JSON.parse(toolResult.content), isError: toolResult.isError };
}

async function getProfile(input: Record<string, unknown>) {
  return (await runTasteTool("muggle-local-taste-profile-get", input)).response;
}

function listDisciplines(preferences: ITastePreferenceRow[]): TasteDiscipline[] {
  return preferences.map((preference) => preference.discipline);
}

beforeEach(() => {
  dataDirectory.path = fs.mkdtempSync(path.join(os.tmpdir(), "taste-get-tool-"));
  const section = {
    preferences: [TasteDiscipline.WebUi, TasteDiscipline.Code, TasteDiscipline.General].map(buildPreference),
    distilledAt: "2026-11-02T00:00:00.000Z",
  };
  setLocalTasteProfileSections({ userSection: section, projectSections: { p1: section } });
});

afterEach(() => {
  fs.rmSync(dataDirectory.path, { recursive: true, force: true });
});

describe("muggle-local-taste-profile-get", () => {
  it("returns every discipline when none is named", async () => {
    const response = await getProfile({});

    expect(listDisciplines(response.profile.userSection.preferences)).toEqual(["WebUi", "Code", "General"]);
  });

  it("returns only Code plus General from each section, with counts of the stored sections", async () => {
    const unfiltered = await getProfile({});
    const response = await getProfile({ disciplines: ["Code"] });

    expect(listDisciplines(response.profile.userSection.preferences)).toEqual(["Code", "General"]);
    expect(listDisciplines(response.profile.projectSections.p1.preferences)).toEqual(["Code", "General"]);
    expect(response.userSectionCharacters).toEqual(unfiltered.userSectionCharacters);
    expect(response.projectSectionCharacters.p1.Code).toBeGreaterThan(0);
    expect(response.projectSectionCharacters.p1.OtherDisciplines).toBeGreaterThan(0);
  });

  it("refuses an unknown discipline", async () => {
    await expect(getProfile({ disciplines: ["Pottery"] })).rejects.toThrow();
  });

  it("returns rows only by default, and a row's context entry with its signals when asked by id", async () => {
    const rowsOnly = await getProfile({});
    const webRowId = rowsOnly.profile.userSection.preferences[0].id;

    const withContext = await getProfile({ contextPreferenceIds: [webRowId], isSignalsIncluded: true });

    expect(rowsOnly.profile.userSection.preferences[0]).not.toHaveProperty("evidence");
    expect(rowsOnly).not.toHaveProperty("contextEntries");
    expect(Object.keys(withContext.contextEntries)).toEqual(["user", "p1"]);
    expect(withContext.contextEntries.user[webRowId].entry.evidence).toHaveLength(1);
    expect(withContext.contextEntries.user[webRowId].signals).toEqual([
      { signalRef: { kind: "ReviewComment", recordedAt: "2026-11-01T00:00:00.000Z" }, signal: null },
    ]);
  });
});

describe("muggle-local-taste-profile-set", () => {
  const writtenRow = {
    subject: "Product",
    statement: "save: bottom-right",
    appliesWhen: "dialog footers",
    context: "Reviewer moved save to the right twice",
    evidence: [{ kind: "ReviewComment", excerpt: "save goes on the right", recordedAt: "2026-12-01T00:00:00.000Z" }],
    category: "VisualDesign",
    discipline: "WebUi",
    signalCount: 2,
    lastSeenAt: "2026-12-01T00:00:00.000Z",
  };

  it("writes the user-wide section and a project's from one sections list", async () => {
    const { response, isError } = await runTasteTool("muggle-local-taste-profile-set", {
      sections: [
        { preferences: [writtenRow], distilledAt: "2026-12-02T00:00:00.000Z" },
        { projectId: "p2", preferences: [writtenRow], distilledAt: "2026-12-02T00:00:00.000Z" },
      ],
    });

    expect(isError).toBe(false);
    expect(response.profile.userSection.preferences.map((row: ITastePreferenceRow) => row.statement)).toContain("save: bottom-right");
    expect(response.profile.projectSections.p2.preferences).toHaveLength(1);
    expect(response.convergences).toEqual([]);
  });

  it("refuses a row off the wording bar and writes nothing", async () => {
    const storedBefore = fs.readFileSync(getTasteProfilePath(dataDirectory.path), "utf-8");

    const { response, isError } = await runTasteTool("muggle-local-taste-profile-set", {
      sections: [
        {
          preferences: [{ ...writtenRow, statement: "Make sure the save button always sits in the bottom-right corner of every dialog" }],
          distilledAt: "2026-12-02T00:00:00.000Z",
        },
      ],
    });

    expect(isError).toBe(true);
    expect(response.error).toBe("WORDING");
    expect(response.wordingFaults[0].problems).toEqual(["rule has 14 words, at most 12"]);
    expect(fs.readFileSync(getTasteProfilePath(dataDirectory.path), "utf-8")).toBe(storedBefore);
  });

  it("refuses an allowance still over after the merges, writes nothing and records the overflow", async () => {
    const overRows = Array.from({ length: 140 }, (_, rowIndex) => ({
      ...writtenRow,
      statement: `rule ${rowIndex}: ${"x".repeat(40)}`,
      appliesWhen: "dialog footers",
    }));

    const { response, isError } = await runTasteTool("muggle-local-taste-profile-set", {
      sections: [{ preferences: overRows, distilledAt: "2026-12-02T00:00:00.000Z" }],
    });

    expect(isError).toBe(true);
    expect(response.error).toBe("OVER_BUDGET");
    expect(response.overBudgetSections[0]).toMatchObject({ sectionName: "user", allowance: "OtherDisciplines" });
    expect(fs.existsSync(getTasteBuildOverflowPath(dataDirectory.path))).toBe(true);
    expect((await getProfile({})).profile.userSection.preferences).toHaveLength(3);
  });

  it("merges a stored row into another and reports the convergence", async () => {
    const storedRows = (await getProfile({})).profile.userSection.preferences;
    const [webRow, , generalRow] = storedRows;
    await runTasteTool("muggle-local-taste-profile-set", {
      sections: [
        {
          preferences: [
            { ...writtenRow, id: undefined, statement: "web rule one" },
            { ...writtenRow, statement: "web rule two" },
          ],
          distilledAt: "2026-12-02T00:00:00.000Z",
        },
      ],
    });
    const twoWebRows = (await getProfile({})).profile.userSection.preferences.filter(
      (row: ITastePreferenceRow) => row.statement.startsWith("web rule"),
    );

    const { response, isError } = await runTasteTool("muggle-local-taste-profile-set", {
      sections: [{ preferences: [], distilledAt: "2026-12-03T00:00:00.000Z" }],
      mergedPreferences: [{ preferenceId: twoWebRows[1].id, intoPreferenceId: twoWebRows[0].id }],
    });

    expect(isError).toBe(false);
    expect(response.convergences).toEqual([
      expect.objectContaining({ survivorId: twoWebRows[0].id, absorbed: [{ id: twoWebRows[1].id, statement: twoWebRows[1].statement }] }),
    ]);
    expect(response.profile.userSection.preferences.map((row: ITastePreferenceRow) => row.id)).toEqual(
      expect.arrayContaining([webRow.id, generalRow.id, twoWebRows[0].id]),
    );
    expect(response.profile.userSection.preferences.map((row: ITastePreferenceRow) => row.id)).not.toContain(twoWebRows[1].id);
  });
});
