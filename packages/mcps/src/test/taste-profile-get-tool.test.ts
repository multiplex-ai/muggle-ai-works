/** The local get tool narrows the profile to the asked disciplines plus General, counting both allowances. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { setLocalTasteProfileSections } from "../shared/taste-profile/taste-profile-service.js";
import {
  TasteCategory,
  TasteDiscipline,
  TasteSignalKind,
  type ITastePreference,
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

function buildPreference(discipline: TasteDiscipline): ITastePreference {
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

async function getProfile(input: Record<string, unknown>) {
  const getTool = allLocalQaTools.find((tool) => tool.name === "muggle-local-taste-profile-get");
  const toolResult = await getTool!.execute({ input: input, correlationId: "test" });
  return JSON.parse(toolResult.content);
}

function listDisciplines(preferences: ITastePreference[]): TasteDiscipline[] {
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
});
