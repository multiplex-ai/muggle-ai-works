/** Tests for the taste profile upload consent gate and the remote taste profile tools. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const upstreamExecute = vi.hoisted(() => vi.fn());
const upstreamPut = vi.hoisted(() => vi.fn());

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

vi.mock("../mcp/e2e/upstream-client.js", () => ({ getPromptServiceClient: () => ({ execute: upstreamExecute }) }));

vi.mock("../shared/auth.js", () => ({
  getCallerCredentialsAsync: vi.fn(async () => ({ bearerToken: "test-token" })),
}));

import { GatewayError, McpErrorCode } from "../mcp/e2e/types.js";
import { getQaToolByName } from "../mcp/tools/e2e/tool-registry.js";
import { uploadTasteProfileAsync } from "../mcp/tools/e2e/taste-profile-upload.js";
import { TasteProfileUploadOutcome } from "../mcp/tools/e2e/taste-profile-upload-types.js";
import { writePreferences } from "../shared/preferences-service.js";
import { PreferenceKey, PreferenceValue } from "../shared/preferences-types.js";
import { TASTE_REDACTION_MARKER, TASTE_SECTION_CHARACTER_BUDGET } from "../shared/taste-profile/constants.js";
import { getTasteFoldStatePath, getTasteProfileViewPath } from "../shared/taste-profile/taste-paths.js";
import { appendTasteSignal } from "../shared/taste-profile/taste-signal-journal.js";
import {
  createLocalTasteCustomDiscipline,
  deleteLocalTasteCustomDiscipline,
  getLocalTasteProfileOverview,
  readLocalJoinedTasteProfile,
  readLocalTasteProfile,
  setLocalTasteProfileSections,
} from "../shared/taste-profile/taste-profile-service.js";
import { readTasteUploadState } from "../shared/taste-profile/taste-upload-state-store.js";
import { resolveTasteProfileUploadDecision } from "../shared/taste-profile/taste-profile-upload-gate.js";
import {
  TasteCategory,
  TasteDiscipline,
  TasteProfileUploadDecision,
  TasteSignalKind,
  TasteSubject,
  type ITasteJoinedPreference,
  type ITasteSection,
  type ITasteUploadedPreference,
} from "../shared/taste-profile/types.js";

function buildSection(statement: string): ITasteSection<ITasteJoinedPreference> {
  return {
    preferences: [
      {
        statement: statement,
        appliesWhen: "Naming new routes and tables",
        evidence: [{ kind: TasteSignalKind.ReviewComment, excerpt: "use kebab-case here", recordedAt: "2026-11-01T00:00:00.000Z" }],
        category: TasteCategory.Naming,
        discipline: TasteDiscipline.WebUi,
        signalCount: 3,
        lastSeenAt: "2026-11-01T00:00:00.000Z",
      },
    ],
    distilledAt: "2026-11-02T00:00:00.000Z",
  };
}

let dataDir: string;

function setUploadPreference(preferenceValue: PreferenceValue): void {
  writePreferences({ [PreferenceKey.TasteProfileUpload]: preferenceValue }, dataDir);
}

function upload(hasUserApprovedThisUpload: boolean) {
  return uploadTasteProfileAsync({
    hasUserApprovedThisUpload: hasUserApprovedThisUpload,
    correlationId: "test-correlation",
    dataDirOverride: dataDir,
  });
}

let serverProfileData: unknown;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "taste-upload-"));
  serverProfileData = { userSection: null, projectSections: {} };
  upstreamPut.mockReset();
  upstreamPut.mockResolvedValue({ statusCode: 200, data: { userSection: null, projectSections: {} }, headers: {} });
  upstreamExecute.mockReset();
  upstreamExecute.mockImplementation(async (upstreamCall: { method: string }, ...forwardedArguments: unknown[]) =>
    upstreamCall.method === "GET"
      ? { statusCode: 200, data: serverProfileData, headers: {} }
      : upstreamPut(upstreamCall, ...forwardedArguments),
  );
});

afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("resolveTasteProfileUploadDecision", () => {
  it.each([
    [PreferenceValue.Never, true, TasteProfileUploadDecision.Refuse],
    [PreferenceValue.Never, false, TasteProfileUploadDecision.Refuse],
    [PreferenceValue.Always, false, TasteProfileUploadDecision.Upload],
    [PreferenceValue.Ask, true, TasteProfileUploadDecision.Upload],
    [PreferenceValue.Ask, false, TasteProfileUploadDecision.NeedsConsent],
  ])("%s with approval %s → %s", (preferenceValue, hasUserApprovedThisUpload, expectedDecision) => {
    expect(resolveTasteProfileUploadDecision(preferenceValue, hasUserApprovedThisUpload)).toBe(expectedDecision);
  });
});

describe("uploadTasteProfileAsync", () => {
  it("sends nothing when the local profile is empty", async () => {
    setUploadPreference(PreferenceValue.Always);
    const uploadResult = await upload(true);

    expect(uploadResult.outcome).toBe(TasteProfileUploadOutcome.NothingToUpload);
    expect(upstreamPut).not.toHaveBeenCalled();
  });

  it("refuses under never, even with approval", async () => {
    setLocalTasteProfileSections({ userSection: buildSection("Use kebab-case routes") }, dataDir);
    setUploadPreference(PreferenceValue.Never);

    const uploadResult = await upload(true);

    expect(uploadResult.outcome).toBe(TasteProfileUploadOutcome.Refused);
    expect(upstreamPut).not.toHaveBeenCalled();
  });

  it("asks for consent under the default ask, returning the screened profile", async () => {
    setLocalTasteProfileSections({ userSection: buildSection("Ping ops@example.com on failures") }, dataDir);

    const uploadResult = await upload(false);

    expect(uploadResult.outcome).toBe(TasteProfileUploadOutcome.NeedsConsent);
    expect(uploadResult.redactionCount).toBe(1);
    expect(uploadResult.screenedProfile?.userSection?.preferences[0].statement).toBe(`Ping ${TASTE_REDACTION_MARKER} on failures`);
    expect(upstreamPut).not.toHaveBeenCalled();
  });

  it("uploads the screened sections under ask with approval", async () => {
    setLocalTasteProfileSections(
      { userSection: buildSection("Ping ops@example.com on failures"), projectSections: { p1: buildSection("Name tables in plural") } },
      dataDir,
    );

    const uploadResult = await upload(true);

    expect(uploadResult.outcome).toBe(TasteProfileUploadOutcome.Uploaded);
    expect(uploadResult.hasUploadedUserSection).toBe(true);
    expect(uploadResult.uploadedProjectIds).toEqual(["p1"]);
    expect(upstreamPut).toHaveBeenCalledTimes(1);
    const [upstreamCall, credentials, correlationId] = upstreamPut.mock.calls[0];
    expect(upstreamCall.method).toBe("PUT");
    expect(upstreamCall.path).toBe("/v1/protected/muggle-test/taste-profile");
    expect(upstreamCall.body.userSection.preferences[0].statement).toBe(`Ping ${TASTE_REDACTION_MARKER} on failures`);
    expect(upstreamCall.body.projectSections.p1).toMatchObject({ preferences: buildSection("Name tables in plural").preferences });
    expect(Number.isNaN(Date.parse(upstreamCall.body.projectSections.p1.distilledAt))).toBe(false);
    expect(upstreamCall.body.projectSections.p1.preferences[0].id).toMatch(/^tp_[0-9a-f]{12}$/);
    expect(credentials).toEqual({ bearerToken: "test-token" });
    expect(correlationId).toBe("test-correlation");
  });

  it("sends profanity masked while the local profile keeps the words", async () => {
    setLocalTasteProfileSections({ userSection: buildSection("No fucking drafts") }, dataDir);

    const uploadResult = await upload(true);

    expect(uploadResult.redactionCount).toBe(1);
    expect(upstreamPut.mock.calls[0][0].body.userSection.preferences[0].statement).toBe("No f****** drafts");
    expect(readLocalTasteProfile(dataDir).userSection?.preferences[0].statement).toBe("No fucking drafts");
    expect(getLocalTasteProfileOverview(dataDir).sectionUploadReports.user.status).toBe("matches-uploaded-copy");
  });

  it("sends each preference's examples screened", async () => {
    const sectionWithExamples = buildSection("Open each email with what the reader gains");
    sectionWithExamples.preferences[0].examples = {
      follows: "Your checkout now passes every test we ran.",
      breaks: "Write to ops@example.com, I hope this email finds you well.",
    };
    setLocalTasteProfileSections({ userSection: sectionWithExamples }, dataDir);

    await upload(true);

    const storedRow = readLocalTasteProfile(dataDir).userSection?.preferences[0];
    expect(upstreamPut.mock.calls[0][0].body.userSection.preferences[0].examples).toEqual({
      follows: "Your checkout now passes every test we ran.",
      breaks: `Write to ${TASTE_REDACTION_MARKER}, I hope this email finds you well.`,
      writtenAt: storedRow?.updatedAt,
    });
  });

  it("sends each preference's discipline and records per-section upload state", async () => {
    const mobileSection = buildSection("Thumb-reachable primary actions");
    mobileSection.preferences[0].discipline = TasteDiscipline.MobileApp;
    setLocalTasteProfileSections({ userSection: buildSection("Use kebab-case routes"), projectSections: { p1: mobileSection } }, dataDir);
    setUploadPreference(PreferenceValue.Always);

    expect(fs.readFileSync(getTasteProfileViewPath(dataDir), "utf-8")).toContain("Last uploaded: never uploaded");
    await upload(false);

    const uploadedBody = upstreamPut.mock.calls[0][0].body;
    expect(uploadedBody.userSection.preferences[0].discipline).toBe(TasteDiscipline.WebUi);
    expect(uploadedBody.projectSections.p1.preferences[0].discipline).toBe(TasteDiscipline.MobileApp);
    expect(Object.keys(readTasteUploadState(dataDir)).sort()).toEqual(["p1", "user"]);
    const viewText = fs.readFileSync(getTasteProfileViewPath(dataDir), "utf-8");
    expect(viewText).toContain("— matches uploaded copy");
    expect(viewText).not.toContain("never uploaded");

    setLocalTasteProfileSections({ projectSections: { p1: buildSection("Changed after upload") } }, dataDir);
    expect(fs.readFileSync(getTasteProfileViewPath(dataDir), "utf-8")).toContain("— changed since upload");
  });

  it("sends each preference's and section's times, and records the backend's receipt time per section", async () => {
    setLocalTasteProfileSections(
      { userSection: buildSection("Use kebab-case routes"), projectSections: { p1: buildSection("Dates as YYYY-MM-DD") } },
      dataDir,
    );
    setUploadPreference(PreferenceValue.Always);
    upstreamPut.mockResolvedValueOnce({
      statusCode: 200,
      data: { userSection: { preferences: [], distilledAt: "2026-12-01T00:00:00.000Z", uploadedAt: "2026-12-16T10:00:00.000Z" }, projectSections: {} },
      headers: {},
    });

    await upload(false);

    const storedSection = readLocalTasteProfile(dataDir).userSection;
    const sentSection = upstreamPut.mock.calls[0][0].body.userSection;
    expect(sentSection).toMatchObject({ createdAt: storedSection?.createdAt, updatedAt: storedSection?.updatedAt });
    expect(sentSection.preferences[0]).toMatchObject({
      firstSeenAt: storedSection?.preferences[0].firstSeenAt,
      updatedAt: storedSection?.preferences[0].updatedAt,
    });
    expect(readTasteUploadState(dataDir).user.uploadedAt).toBe("2026-12-16T10:00:00.000Z");
    expect(readTasteUploadState(dataDir).p1.uploadedAt).not.toBe("2026-12-16T10:00:00.000Z");
  });

  it("records no upload state when the upload is not sent", async () => {
    setLocalTasteProfileSections({ userSection: buildSection("Use kebab-case routes") }, dataDir);

    await upload(false);

    expect(readTasteUploadState(dataDir)).toEqual({});
  });

  it("uploads under always without approval and omits a missing user section", async () => {
    setLocalTasteProfileSections({ projectSections: { p1: buildSection("Dates as YYYY-MM-DD") } }, dataDir);
    setUploadPreference(PreferenceValue.Always);

    const uploadResult = await upload(false);

    expect(uploadResult.outcome).toBe(TasteProfileUploadOutcome.Uploaded);
    expect(upstreamPut.mock.calls[0][0].body).toMatchObject({
      projectSections: { p1: { preferences: buildSection("Dates as YYYY-MM-DD").preferences } },
    });
    expect(upstreamPut.mock.calls[0][0].body).not.toHaveProperty("userSection");
  });

  it("refuses a section over the budget without sending", async () => {
    fs.mkdirSync(path.join(dataDir, "taste"), { recursive: true });
    fs.writeFileSync(
      path.join(dataDir, "taste", "profile.json"),
      JSON.stringify({ userSection: buildSection("x".repeat(TASTE_SECTION_CHARACTER_BUDGET + 1)), projectSections: {} }),
    );
    setUploadPreference(PreferenceValue.Always);

    const uploadResult = await upload(false);

    expect(uploadResult.outcome).toBe(TasteProfileUploadOutcome.OverBudget);
    expect(uploadResult.message).toContain(
      `Over the ${TASTE_SECTION_CHARACTER_BUDGET.toLocaleString("en-US")}-character allowance: user (other disciplines, `,
    );
    expect(upstreamPut).not.toHaveBeenCalled();
  });
});

function buildCodeAndWebSection(): ITasteSection<ITasteJoinedPreference> {
  const webSection = buildSection("Primary actions sit bottom-right");
  const codePreference = { ...buildSection("Keep types in their own file").preferences[0], discipline: TasteDiscipline.Code };
  return { ...webSection, preferences: [...webSection.preferences, codePreference] };
}

function buildRefusal(message: string, statusCode: number = 400): GatewayError {
  return new GatewayError({ code: McpErrorCode.INVALID_ARGUMENT, message: message, statusCode: statusCode });
}

const UNKNOWN_DISCIPLINE_MESSAGE =
  "ProjectSections.p1.preferences.1.discipline: Invalid enum value. Expected 'WebUi' | 'General', received 'Code'";

describe("upload to a server that does not accept Code", () => {
  beforeEach(() => {
    setLocalTasteProfileSections(
      { userSection: buildSection("Use kebab-case routes"), projectSections: { p1: buildCodeAndWebSection() } },
      dataDir,
    );
    setUploadPreference(PreferenceValue.Always);
  });

  it("uploads everything but Code and says Code stayed on the machine", async () => {
    upstreamPut.mockRejectedValueOnce(buildRefusal(UNKNOWN_DISCIPLINE_MESSAGE));

    const uploadResult = await upload(false);

    expect(upstreamPut).toHaveBeenCalledTimes(2);
    const retriedBody = upstreamPut.mock.calls[1][0].body;
    expect(retriedBody.userSection.preferences).toHaveLength(1);
    expect(retriedBody.projectSections.p1.preferences.map((preference: { discipline: string }) => preference.discipline)).toEqual([
      TasteDiscipline.WebUi,
    ]);
    expect(uploadResult.outcome).toBe(TasteProfileUploadOutcome.Uploaded);
    expect(uploadResult.heldBackDisciplines).toEqual([TasteDiscipline.Code]);
    expect(uploadResult.message).toContain("without Code taste");

    expect(readTasteUploadState(dataDir).p1.heldBackDisciplines).toEqual([TasteDiscipline.Code]);
    expect(readTasteUploadState(dataDir).user.heldBackDisciplines).toBeUndefined();
    const viewText = fs.readFileSync(getTasteProfileViewPath(dataDir), "utf-8");
    expect(viewText).toContain("— matches uploaded copy; taste in a discipline the server does not accept yet stayed on this machine");
    expect(viewText).toContain("#### Keep types in their own file");
  });

  it("reports a later change to the uploaded preferences as changed since upload", async () => {
    upstreamPut.mockRejectedValueOnce(buildRefusal(UNKNOWN_DISCIPLINE_MESSAGE));
    await upload(false);

    setLocalTasteProfileSections({ projectSections: { p1: buildSection("Changed after upload") } }, dataDir);

    expect(fs.readFileSync(getTasteProfileViewPath(dataDir), "utf-8")).toContain("— changed since upload");
  });

  it("sends Code once the server accepts it", async () => {
    const uploadResult = await upload(false);

    expect(upstreamPut).toHaveBeenCalledTimes(1);
    expect(upstreamPut.mock.calls[0][0].body.projectSections.p1.preferences).toHaveLength(2);
    expect(uploadResult.heldBackDisciplines).toEqual([]);
    expect(readTasteUploadState(dataDir).p1.heldBackDisciplines).toBeUndefined();
  });

  it.each([
    ["another 400", buildRefusal("ProjectSections.p1.preferences.1.statement: Required")],
    ["a server error", buildRefusal(UNKNOWN_DISCIPLINE_MESSAGE, 500)],
  ])("does not retry %s", async (_label, refusal) => {
    upstreamPut.mockRejectedValue(refusal);

    await expect(upload(false)).rejects.toBe(refusal);

    expect(upstreamPut).toHaveBeenCalledTimes(1);
    expect(readTasteUploadState(dataDir)).toEqual({});
  });

  it("does not retry a discipline refusal when the profile holds no Code", async () => {
    setLocalTasteProfileSections({ projectSections: { p1: buildSection("Dates as YYYY-MM-DD") } }, dataDir);
    const refusal = buildRefusal(UNKNOWN_DISCIPLINE_MESSAGE);
    upstreamPut.mockRejectedValue(refusal);

    await expect(upload(false)).rejects.toBe(refusal);

    expect(upstreamPut).toHaveBeenCalledTimes(1);
  });
});

describe("upload to a server that does not accept Email", () => {
  function buildPreferenceIn(statement: string, discipline: TasteDiscipline) {
    return { ...buildSection(statement).preferences[0], discipline: discipline };
  }

  function listSentDisciplines(callIndex: number, projectId: string): string[] {
    return upstreamPut.mock.calls[callIndex][0].body.projectSections[projectId].preferences.map(
      (preference: { discipline: string }) => preference.discipline,
    );
  }

  beforeEach(() => {
    setLocalTasteProfileSections(
      {
        projectSections: {
          p1: {
            ...buildSection("Primary actions sit bottom-right"),
            preferences: [
              buildPreferenceIn("Primary actions sit bottom-right", TasteDiscipline.WebUi),
              buildPreferenceIn("Keep types in their own file", TasteDiscipline.Code),
              buildPreferenceIn("Copy sales on every customer email", TasteDiscipline.Email),
            ],
          },
        },
      },
      dataDir,
    );
    setUploadPreference(PreferenceValue.Always);
  });

  it("holds back only Email when the server accepts Code", async () => {
    upstreamPut.mockRejectedValueOnce(
      buildRefusal("ProjectSections.p1.preferences.2.discipline: Invalid enum value, received 'Email'"),
    );

    const uploadResult = await upload(false);

    expect(upstreamPut).toHaveBeenCalledTimes(2);
    expect(listSentDisciplines(1, "p1")).toEqual([TasteDiscipline.WebUi, TasteDiscipline.Code]);
    expect(uploadResult.heldBackDisciplines).toEqual([TasteDiscipline.Email]);
    expect(uploadResult.message).toContain("without Email taste");
    expect(readTasteUploadState(dataDir).p1.heldBackDisciplines).toEqual([TasteDiscipline.Email]);
    expect(fs.readFileSync(getTasteProfileViewPath(dataDir), "utf-8")).toContain(
      "— matches uploaded copy; taste in a discipline the server does not accept yet stayed on this machine",
    );
  });

  it("holds back Code and then Email from a server that predates both", async () => {
    upstreamPut
      .mockRejectedValueOnce(buildRefusal("ProjectSections.p1.preferences.1.discipline: Invalid enum value"))
      .mockRejectedValueOnce(buildRefusal("ProjectSections.p1.preferences.1.discipline: Invalid enum value"));

    const uploadResult = await upload(false);

    expect(upstreamPut).toHaveBeenCalledTimes(3);
    expect(listSentDisciplines(2, "p1")).toEqual([TasteDiscipline.WebUi]);
    expect(uploadResult.heldBackDisciplines).toEqual([TasteDiscipline.Code, TasteDiscipline.Email]);
    expect(uploadResult.message).toContain("without Code and Email taste");
  });

  it("does not hold back a discipline every server accepts", async () => {
    const refusal = buildRefusal("ProjectSections.p1.preferences.0.discipline: Invalid enum value");
    upstreamPut.mockRejectedValue(refusal);

    await expect(upload(false)).rejects.toBe(refusal);

    expect(upstreamPut).toHaveBeenCalledTimes(1);
  });
});

describe("upload to a server from before Writing and Text", () => {
  function buildPreferenceIn(statement: string, discipline: TasteDiscipline, subject: TasteSubject) {
    return { ...buildSection(statement).preferences[0], discipline: discipline, subject: subject };
  }

  function listSentPreferences(callIndex: number): { discipline: string; subject: string }[] {
    return upstreamPut.mock.calls[callIndex][0].body.userSection.preferences;
  }

  beforeEach(() => {
    setLocalTasteProfileSections(
      {
        userSection: {
          ...buildSection("Primary actions sit bottom-right"),
          preferences: [
            buildPreferenceIn("Primary actions sit bottom-right", TasteDiscipline.WebUi, TasteSubject.Product),
            buildPreferenceIn("Button labels: verb first", TasteDiscipline.WebUi, TasteSubject.Text),
            buildPreferenceIn("Design docs: problem before details", TasteDiscipline.Writing, TasteSubject.Text),
          ],
        },
      },
      dataDir,
    );
    setUploadPreference(PreferenceValue.Always);
  });

  it("holds Writing back on the machine when the server refuses it", async () => {
    upstreamPut.mockRejectedValueOnce(buildRefusal("userSection.preferences.2.discipline: Invalid enum value, received 'Writing'"));

    const uploadResult = await upload(false);

    expect(upstreamPut).toHaveBeenCalledTimes(2);
    expect(listSentPreferences(1).map((preference) => preference.discipline)).toEqual([
      TasteDiscipline.WebUi,
      TasteDiscipline.WebUi,
    ]);
    expect(uploadResult.heldBackDisciplines).toEqual([TasteDiscipline.Writing]);
    expect(uploadResult.message).toContain("without Writing taste");
    expect(readTasteUploadState(dataDir).user.heldBackDisciplines).toEqual([TasteDiscipline.Writing]);
  });

  it("resends the Text subject under its former name when the server refuses it, keeping Text locally", async () => {
    upstreamPut.mockRejectedValueOnce(buildRefusal("userSection.preferences.1.subject: Invalid enum value, received 'Text'"));

    await upload(false);

    expect(upstreamPut).toHaveBeenCalledTimes(2);
    expect(listSentPreferences(1).map((preference) => preference.subject)).toEqual(["Product", "Writing", "Writing"]);
    expect(readLocalTasteProfile(dataDir).userSection?.preferences.map((preference) => preference.subject)).toEqual([
      TasteSubject.Product,
      TasteSubject.Text,
      TasteSubject.Text,
    ]);
  });

  it("gives up on a second subject refusal instead of resending forever", async () => {
    const refusal = buildRefusal("userSection.preferences.1.subject: Invalid enum value");
    upstreamPut.mockRejectedValue(refusal);

    await expect(upload(false)).rejects.toBe(refusal);

    expect(upstreamPut).toHaveBeenCalledTimes(2);
  });
});

describe("remote taste profile tools", () => {
  it("get passes projectId as a query parameter", () => {
    const upstreamCall = getQaToolByName("muggle-remote-taste-profile-get")!.mapToUpstream({ projectId: "p1" });
    expect(upstreamCall).toEqual({
      method: "GET",
      path: "/v1/protected/muggle-test/taste-profile",
      queryParams: { projectId: "p1" },
    });
  });

  it("delete targets the whole profile when no projectId is given", () => {
    const upstreamCall = getQaToolByName("muggle-remote-taste-profile-delete")!.mapToUpstream({});
    expect(upstreamCall).toEqual({
      method: "DELETE",
      path: "/v1/protected/muggle-test/taste-profile",
      queryParams: { projectId: undefined },
    });
  });

  it("upload runs locally through the consent gate", () => {
    const uploadTool = getQaToolByName("muggle-remote-taste-profile-upload")!;
    expect(uploadTool.localHandler).toBeDefined();
    expect(uploadTool.inputSchema.safeParse({ hasUserApprovedThisUpload: true }).success).toBe(true);
    expect(uploadTool.inputSchema.safeParse({ hasUserConfirmedShrink: true }).success).toBe(true);
  });
});

function buildServerPreference(statement: string, signalCount: number): Partial<ITasteUploadedPreference> {
  return { statement: statement, signalCount: signalCount, discipline: TasteDiscipline.WebUi };
}

describe("shrink guard against the server copy", () => {
  beforeEach(() => {
    setLocalTasteProfileSections({ userSection: buildSection("Use kebab-case routes") }, dataDir);
    setUploadPreference(PreferenceValue.Always);
  });

  it("holds an upload that drops more than a quarter of the server's preferences, naming what it drops", async () => {
    serverProfileData = {
      userSection: {
        distilledAt: "2026-12-10T00:00:00.000Z",
        preferences: [
          buildServerPreference("Use kebab-case routes", 3),
          buildServerPreference("Keep types in their own file", 1),
          buildServerPreference("Primary actions sit bottom-right", 1),
        ],
      },
      projectSections: {},
    };

    const uploadResult = await upload(false);

    expect(uploadResult.outcome).toBe(TasteProfileUploadOutcome.HeldShrink);
    expect(uploadResult.shrunkSections).toEqual([
      {
        sectionName: "user",
        serverPreferenceCount: 3,
        sentPreferenceCount: 1,
        serverSignalCount: 5,
        sentSignalCount: 3,
        droppedStatements: ["Keep types in their own file", "Primary actions sit bottom-right"],
      },
    ]);
    expect(upstreamPut).not.toHaveBeenCalled();
    expect(readTasteUploadState(dataDir)).toEqual({});
  });

  it("holds an upload that keeps the preferences but drops more than a quarter of their signals", async () => {
    serverProfileData = {
      userSection: { distilledAt: "2026-12-10T00:00:00.000Z", preferences: [buildServerPreference("Use kebab-case routes", 9)] },
      projectSections: {},
    };

    expect((await upload(false)).outcome).toBe(TasteProfileUploadOutcome.HeldShrink);
  });

  it("holds an upload whose count holds but whose lessons replace most of the server's", async () => {
    serverProfileData = {
      userSection: {
        distilledAt: "2026-12-10T00:00:00.000Z",
        preferences: [buildServerPreference("Keep types in their own file", 1)],
      },
      projectSections: {},
    };

    const uploadResult = await upload(false);

    expect(uploadResult.outcome).toBe(TasteProfileUploadOutcome.HeldShrink);
    expect(uploadResult.shrunkSections?.[0]).toMatchObject({
      serverPreferenceCount: 1,
      sentPreferenceCount: 1,
      droppedStatements: ["Keep types in their own file"],
    });
    expect(upstreamPut).not.toHaveBeenCalled();
  });

  it("uploads a drop of exactly a quarter", async () => {
    serverProfileData = {
      userSection: { distilledAt: "2026-12-10T00:00:00.000Z", preferences: [buildServerPreference("Use kebab-case routes", 4)] },
      projectSections: {},
    };

    expect((await upload(false)).outcome).toBe(TasteProfileUploadOutcome.Uploaded);
  });

  it("uploads a held shrink once the user confirms it, without reading the server copy", async () => {
    serverProfileData = {
      userSection: { distilledAt: "2026-12-10T00:00:00.000Z", preferences: [buildServerPreference("Use kebab-case routes", 40)] },
      projectSections: {},
    };

    const uploadResult = await uploadTasteProfileAsync({
      hasUserApprovedThisUpload: false,
      hasUserConfirmedShrink: true,
      correlationId: "test-correlation",
      dataDirOverride: dataDir,
    });

    expect(uploadResult.outcome).toBe(TasteProfileUploadOutcome.Uploaded);
    expect(upstreamExecute).toHaveBeenCalledTimes(1);
  });

  it("counts a server preference a sent row absorbed as carried on, by id or by its rule", async () => {
    setLocalTasteProfileSections(
      {
        userSection: {
          ...buildSection("Use kebab-case routes"),
          preferences: [
            buildSection("Use kebab-case routes").preferences[0],
            {
              ...buildSection("Kebab-case route paths").preferences[0],
              evidence: [{ kind: TasteSignalKind.ReviewComment, excerpt: "kebab paths", recordedAt: "2026-11-03T00:00:00.000Z" }],
              signalCount: 2,
            },
            {
              ...buildSection("Lowercase URL segments").preferences[0],
              evidence: [{ kind: TasteSignalKind.ReviewComment, excerpt: "lowercase urls", recordedAt: "2026-11-04T00:00:00.000Z" }],
              signalCount: 2,
            },
          ],
        },
      },
      dataDir,
    );
    const storedRows = readLocalTasteProfile(dataDir).userSection!.preferences;
    const findStoredRow = (statement: string) => storedRows.find((row) => row.statement === statement)!;
    const [survivorRow, absorbedByIdRow, absorbedByRuleRow] = [
      findStoredRow("Use kebab-case routes"),
      findStoredRow("Kebab-case route paths"),
      findStoredRow("Lowercase URL segments"),
    ];
    setLocalTasteProfileSections({ userSection: { ...buildSection("Use kebab-case routes"), preferences: [] } }, dataDir, {
      retiredPreferenceIds: [],
      mergedPreferences: [
        { preferenceId: absorbedByIdRow.id as string, intoPreferenceId: survivorRow.id as string },
        { preferenceId: absorbedByRuleRow.id as string, intoPreferenceId: survivorRow.id as string },
      ],
    });
    serverProfileData = {
      userSection: {
        distilledAt: "2026-12-10T00:00:00.000Z",
        preferences: [
          { ...buildServerPreference("Use kebab-case routes", 3), id: survivorRow.id },
          { ...buildServerPreference("Kebab-case route paths", 2), id: absorbedByIdRow.id },
          buildServerPreference("Lowercase URL segments", 2),
        ],
      },
      projectSections: {},
    };

    const uploadResult = await upload(false);

    expect(uploadResult.outcome).toBe(TasteProfileUploadOutcome.Uploaded);
    expect(upstreamPut.mock.calls[0][0].body.userSection.preferences).toHaveLength(1);
    expect(upstreamPut.mock.calls[0][0].body.userSection.preferences[0].signalCount).toBe(7);
  });

  it("compares only the sections being sent", async () => {
    serverProfileData = {
      userSection: null,
      projectSections: {
        p9: { distilledAt: "2026-12-10T00:00:00.000Z", preferences: [buildServerPreference("Project taste", 12)] },
      },
    };

    expect((await upload(false)).outcome).toBe(TasteProfileUploadOutcome.Uploaded);
  });
});

describe("rows with their context entries", () => {
  it("sends each row's examples and newest evidence inline from its context entry, and never the prose context or signal references", async () => {
    const preferenceWithContext: ITasteJoinedPreference = {
      ...buildSection("routes: kebab-case").preferences[0],
      appliesWhen: "new routes",
      context: "Reviewer renamed three camelCase routes in one PR",
      examples: { follows: "/user-settings", breaks: "/userSettings" },
      signalRefs: [{ kind: TasteSignalKind.ReviewComment, recordedAt: "2026-11-01T00:00:00.000Z", signalId: "ts_0123456789ab" }],
    };
    setLocalTasteProfileSections({ userSection: { ...buildSection("x"), preferences: [preferenceWithContext] } }, dataDir);
    setUploadPreference(PreferenceValue.Always);

    await upload(false);

    const sentPreference = upstreamPut.mock.calls[0][0].body.userSection.preferences[0];
    expect(sentPreference).toMatchObject({
      statement: "routes: kebab-case",
      appliesWhen: "new routes",
      examples: { follows: "/user-settings", breaks: "/userSettings" },
      evidence: preferenceWithContext.evidence,
    });
    expect(sentPreference).not.toHaveProperty("context");
    expect(sentPreference).not.toHaveProperty("signalRefs");
    expect(sentPreference).not.toHaveProperty("isChatBacked");
  });

  it("resends to a backend that refuses for size with one excerpt per row, then without examples, leaving the local profile as it was", async () => {
    const preferenceWithThreeExcerpts: ITasteJoinedPreference = {
      ...buildSection("routes: kebab-case").preferences[0],
      evidence: ["2026-11-03", "2026-11-02", "2026-11-01"].map((recordedDay) => ({
        kind: TasteSignalKind.ReviewComment,
        excerpt: `said on ${recordedDay}`,
        recordedAt: `${recordedDay}T00:00:00.000Z`,
      })),
      examples: { follows: "/user-settings", breaks: "/userSettings" },
    };
    setLocalTasteProfileSections({ userSection: { ...buildSection("x"), preferences: [preferenceWithThreeExcerpts] } }, dataDir);
    setUploadPreference(PreferenceValue.Always);
    const sizeRefusal = buildRefusal("userSection: statements, contexts and evidence in the shared allowance must total at most 8000 characters");
    upstreamPut.mockRejectedValueOnce(sizeRefusal).mockRejectedValueOnce(sizeRefusal);

    const uploadResult = await upload(false);

    expect(uploadResult.outcome).toBe(TasteProfileUploadOutcome.Uploaded);
    const sentBodies = upstreamPut.mock.calls.map((upstreamCall) => upstreamCall[0].body.userSection.preferences[0]);
    expect(sentBodies.map((sentPreference) => sentPreference.evidence.length)).toEqual([3, 1, 1]);
    expect(sentBodies.map((sentPreference) => "examples" in sentPreference)).toEqual([true, true, false]);
    expect(sentBodies[1].evidence[0].recordedAt).toBe("2026-11-03T00:00:00.000Z");
    expect(readLocalJoinedTasteProfile(dataDir).userSection?.preferences[0].evidence).toHaveLength(3);
  });

  it("gives up after the last smaller resend and reports the refusal", async () => {
    setLocalTasteProfileSections({ userSection: buildSection("routes: kebab-case") }, dataDir);
    setUploadPreference(PreferenceValue.Always);
    upstreamPut.mockRejectedValue(buildRefusal("userSection: statements and contexts in the shared allowance must total at most 8000 characters"));

    await expect(upload(false)).rejects.toThrow("must total at most 8000 characters");
    expect(upstreamPut).toHaveBeenCalledTimes(3);
  });
});

describe("preferences that stay on the machine", () => {
  function buildPreferenceWith(statement: string, overrides: Partial<ITasteJoinedPreference>): ITasteJoinedPreference {
    return { ...buildSection(statement).preferences[0], ...overrides };
  }

  it("sends neither way-of-working nor chat-derived preferences, nor repeat corrections and estimate sources", async () => {
    const section: ITasteSection<ITasteJoinedPreference> = {
      distilledAt: "2026-12-14T00:00:00.000Z",
      preferences: [
        buildPreferenceWith("Use kebab-case routes", {
          subject: TasteSubject.Product,
          repeatCorrectionCount: 2,
          repeatCorrectionsByDay: { "2026-12-12": 2 },
        }),
        buildPreferenceWith("Open a draft PR only when asked", { subject: TasteSubject.WayOfWorking }),
        buildPreferenceWith("Never say free", {
          subject: TasteSubject.Text,
          evidence: [{ kind: TasteSignalKind.ChatChoice, excerpt: "don't fucking say free", recordedAt: "2026-12-11T00:00:00.000Z" }],
        }),
      ],
    };
    setLocalTasteProfileSections({ userSection: section }, dataDir);
    setUploadPreference(PreferenceValue.Always);

    const uploadResult = await upload(false);

    const sentPreferences = upstreamPut.mock.calls[0][0].body.userSection.preferences;
    expect(sentPreferences.map((preference: ITasteUploadedPreference) => preference.statement)).toEqual(["Use kebab-case routes"]);
    expect(sentPreferences[0].subject).toBe(TasteSubject.Product);
    expect(sentPreferences[0]).not.toHaveProperty("createdAtSource");
    expect(sentPreferences[0]).not.toHaveProperty("repeatCorrectionCount");
    expect(sentPreferences[0]).not.toHaveProperty("repeatCorrectionsByDay");
    expect(uploadResult.keptLocalPreferenceCount).toBe(2);
    expect(uploadResult.keptLocalChatPreferenceCount).toBe(1);
    expect(readLocalTasteProfile(dataDir).userSection?.preferences).toHaveLength(3);
    expect(readLocalTasteProfile(dataDir).userSection?.preferences.find((row) => row.statement === "Never say free")?.isChatBacked).toBe(true);
    expect(getLocalTasteProfileOverview(dataDir).sectionUploadReports.user.status).toBe("matches-uploaded-copy");
  });

  it("sends no row creation time, arrival time, fold point or repeat correction, and a valid distilled time", async () => {
    const citedSignals = ["2026-12-01T00:00:00.000Z", "2026-12-05T00:00:00.000Z"].map((recordedAt) =>
      appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "fixture comment", recordedAt: recordedAt }, dataDir),
    );
    setLocalTasteProfileSections(
      {
        userSection: {
          preferences: [
            buildPreferenceWith("Use kebab-case routes", {
              subject: TasteSubject.Product,
              signalRefs: citedSignals.map((signal) => ({ kind: signal.kind, recordedAt: signal.recordedAt, signalId: signal.id })),
            }),
          ],
        },
      },
      dataDir,
    );
    setUploadPreference(PreferenceValue.Always);

    await upload(false);

    const sentSection = upstreamPut.mock.calls[0][0].body.userSection;
    const localRow = readLocalTasteProfile(dataDir).userSection?.preferences[0];
    expect(localRow).toMatchObject({ repeatCorrectionCount: 2, createdAt: expect.any(String) });
    expect(fs.existsSync(getTasteFoldStatePath(dataDir))).toBe(true);
    for (const localOnlyField of ["journaledAt", "foldPoints", "repeatCorrection", "createdAtSource"]) {
      expect(JSON.stringify(sentSection)).not.toContain(localOnlyField);
    }
    expect(sentSection.preferences[0]).not.toHaveProperty("createdAt");
    expect(sentSection.preferences[0].firstSeenAt).toBe("2026-11-01T00:00:00.000Z");
    expect(Number.isNaN(Date.parse(sentSection.distilledAt))).toBe(false);
  });

  describe("tasteChatUpload", () => {
    function writeChatSection(): void {
      setLocalTasteProfileSections(
        {
          userSection: {
            distilledAt: "2026-12-14T00:00:00.000Z",
            preferences: [
              buildPreferenceWith("Use kebab-case routes", { subject: TasteSubject.Product }),
              buildPreferenceWith("Open a draft PR only when asked", { subject: TasteSubject.WayOfWorking }),
              buildPreferenceWith("Review chat in one pass", {
                subject: TasteSubject.WayOfWorking,
                evidence: [{ kind: TasteSignalKind.ChatChoice, excerpt: "one pass please", recordedAt: "2026-12-10T00:00:00.000Z" }],
              }),
              buildPreferenceWith("Never say free to jane.doe@example.com", {
                subject: TasteSubject.Text,
                evidence: [{ kind: TasteSignalKind.ChatChoice, excerpt: "don't fucking say free", recordedAt: "2026-12-11T00:00:00.000Z" }],
                examples: { follows: "Available for all plans", breaks: "Free shit for everyone" },
              }),
            ],
          },
        },
        dataDir,
      );
      setUploadPreference(PreferenceValue.Always);
    }

    function sentStatements(): string[] {
      return upstreamPut.mock.calls[0][0].body.userSection.preferences.map(
        (preference: ITasteUploadedPreference) => preference.statement,
      );
    }

    it.each([undefined, PreferenceValue.Ask, PreferenceValue.Never])(
      "keeps chat-derived preferences on the machine under %s, as without the preference",
      async (chatUploadPreference) => {
        writeChatSection();
        if (chatUploadPreference !== undefined) {
          writePreferences({ [PreferenceKey.TasteChatUpload]: chatUploadPreference }, dataDir);
        }

        const uploadResult = await upload(false);

        expect(sentStatements()).toEqual(["Use kebab-case routes"]);
        expect(uploadResult.keptLocalPreferenceCount).toBe(3);
        expect(uploadResult.keptLocalChatPreferenceCount).toBe(1);
        expect(getLocalTasteProfileOverview(dataDir).sectionUploadReports.user.status).toBe("matches-uploaded-copy");
      },
    );

    it("uploads chat-derived preferences redacted and masked under always, and never a way-of-working one", async () => {
      writeChatSection();
      writePreferences({ [PreferenceKey.TasteChatUpload]: PreferenceValue.Always }, dataDir);

      const uploadResult = await upload(false);

      const sentPreferences = upstreamPut.mock.calls[0][0].body.userSection.preferences;
      expect(sentStatements()).toEqual([`Never say free to ${TASTE_REDACTION_MARKER}`, "Use kebab-case routes"]);
      expect(sentPreferences[0].evidence[0].excerpt).toBe("don't f****** say free");
      expect(sentPreferences[0].examples.breaks).toBe("Free s*** for everyone");
      expect(sentPreferences.map((preference: ITasteUploadedPreference) => preference.subject)).not.toContain(TasteSubject.WayOfWorking);
      expect(uploadResult.keptLocalPreferenceCount).toBe(2);
      expect(uploadResult.keptLocalChatPreferenceCount).toBe(0);
      expect(readLocalTasteProfile(dataDir).userSection?.preferences.map((row) => row.statement)).toContain(
        "Never say free to jane.doe@example.com",
      );
      expect(getLocalTasteProfileOverview(dataDir).sectionUploadReports.user.status).toBe("matches-uploaded-copy");
    });

    it("reads a section uploaded without chat rows as changed once chat upload is turned on", async () => {
      writeChatSection();
      await upload(false);

      writePreferences({ [PreferenceKey.TasteChatUpload]: PreferenceValue.Always }, dataDir);

      expect(getLocalTasteProfileOverview(dataDir).sectionUploadReports.user.status).toBe("changed-since-upload");
    });
  });
});

describe("upload of custom disciplines", () => {
  const SLIDE_DECKS_COVERS = "presentation slides: layout, text density, chart style";

  function buildCustomSection(disciplineId: string): ITasteSection<ITasteJoinedPreference> {
    const webSection = buildSection("Use kebab-case routes");
    return {
      ...webSection,
      preferences: [
        ...webSection.preferences,
        { ...webSection.preferences[0], statement: "Slides: one idea each", discipline: disciplineId, subject: TasteSubject.Product },
      ],
    };
  }

  function defineSlideDecks(): string {
    return createLocalTasteCustomDiscipline("Slide decks", SLIDE_DECKS_COVERS, dataDir).customDiscipline!.id;
  }

  beforeEach(() => {
    setUploadPreference(PreferenceValue.Always);
  });

  it("sends the definitions, screened, beside the sections and their preferences", async () => {
    const disciplineId = createLocalTasteCustomDiscipline("Decks for ops@example.com", SLIDE_DECKS_COVERS, dataDir).customDiscipline!.id;
    setLocalTasteProfileSections({ userSection: buildCustomSection(disciplineId) }, dataDir);

    const uploadResult = await upload(false);

    const sentBody = upstreamPut.mock.calls[0][0].body;
    expect(sentBody.customDisciplines).toHaveLength(1);
    expect(sentBody.customDisciplines[0]).toMatchObject({ id: disciplineId, name: `Decks for ${TASTE_REDACTION_MARKER}`, coversLine: SLIDE_DECKS_COVERS });
    expect(sentBody.customDisciplines[0].createdAt).toBeDefined();
    expect(sentBody.customDisciplines[0].updatedAt).toBeDefined();
    expect(sentBody.userSection.preferences.map((preference: { discipline: string }) => preference.discipline)).toEqual([
      TasteDiscipline.WebUi,
      disciplineId,
    ]);
    expect(uploadResult.message).toContain("Code, Email and custom-discipline taste");
  });

  it("sends an empty definitions list when there are none, so a deleted last definition leaves the server too", async () => {
    setLocalTasteProfileSections({ userSection: buildSection("Use kebab-case routes") }, dataDir);

    await upload(false);

    expect(upstreamPut.mock.calls[0][0].body.customDisciplines).toEqual([]);
  });

  it("holds back a custom discipline a backend refuses and names it", async () => {
    const disciplineId = defineSlideDecks();
    setLocalTasteProfileSections({ userSection: buildCustomSection(disciplineId) }, dataDir);
    upstreamPut.mockRejectedValueOnce(buildRefusal("userSection.preferences.1.discipline: Invalid enum value"));

    const uploadResult = await upload(false);

    expect(upstreamPut).toHaveBeenCalledTimes(2);
    expect(upstreamPut.mock.calls[1][0].body.userSection.preferences).toHaveLength(1);
    expect(uploadResult.heldBackDisciplines).toEqual([disciplineId]);
    expect(uploadResult.message).toContain("without Slide decks taste");
    expect(readTasteUploadState(dataDir).user.heldBackDisciplines).toEqual([disciplineId]);
  });

  it("lets a deletion remove the discipline's server preferences without the shrink guard holding the upload", async () => {
    const disciplineId = defineSlideDecks();
    setLocalTasteProfileSections({ userSection: buildSection("Use kebab-case routes") }, dataDir);
    serverProfileData = {
      userSection: {
        distilledAt: "2026-12-10T00:00:00.000Z",
        preferences: [
          buildServerPreference("Use kebab-case routes", 3),
          { statement: "Slides: one idea each", signalCount: 4, discipline: disciplineId },
          { statement: "Charts: label every axis", signalCount: 4, discipline: disciplineId },
        ],
      },
      projectSections: {},
    };

    expect((await upload(false)).outcome).toBe(TasteProfileUploadOutcome.HeldShrink);
    deleteLocalTasteCustomDiscipline(disciplineId, dataDir);
    const uploadResult = await upload(false);

    expect(uploadResult.outcome).toBe(TasteProfileUploadOutcome.Uploaded);
    expect(upstreamPut).toHaveBeenCalledTimes(1);
  });
});
