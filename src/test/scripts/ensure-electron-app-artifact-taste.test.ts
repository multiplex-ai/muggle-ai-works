import { existsSync, mkdirSync } from "fs";
import { join } from "path";
import { describe, it, expect, vi } from "vitest";

import { TasteDiscipline } from "../../../packages/mcps/src/shared/taste-profile/types.js";
import { TASTE_SESSION_INLINE_ROWS_MAX_CHARACTERS } from "../../taste-check/constants.js";
import {
  isBashAvailable,
  makeWarmHookHome,
  runEnsureElectronAppHook,
  writeMuggleDataFile,
} from "./ensure-electron-app-hook-harness.js";

// Each case spawns bash plus a node child; contention on a shared runner takes seconds.
vi.setConfig({ testTimeout: 180_000 });

const ARTIFACT_RULE_MARKER = "Artifact taste: before you create or modify an artifact";
const NO_TASTE_MARKER = "No taste is recorded yet";
const INLINE_HEADING = "The user's Email, Writing and General taste:";
const INLINE_POINTER_MARKER = "runs past what a session carries";
const PROFILE_PATH = "taste/profile.json";
const CONTEXT_PATH = "taste/context.json";
const DISCIPLINES_PATH = "taste/disciplines.json";

function makePreference(id: string, statement: string, discipline: string, appliesWhen = "any document"): Record<string, unknown> {
  return {
    id: id,
    subject: "Text",
    statement: statement,
    appliesWhen: appliesWhen,
    category: "Content",
    discipline: discipline,
    signalCount: 1,
    lastSeenAt: "2026-12-01T00:00:00.000Z",
    firstSeenAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
}

function makeSection(preferences: Record<string, unknown>[]): Record<string, unknown> {
  return {
    distilledAt: "2026-12-01T00:00:00.000Z",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    preferences: preferences,
  };
}

function contextEntry(preferenceId: string, examples?: { follows: string; breaks: string }): Record<string, unknown> {
  return {
    preferenceId: preferenceId,
    context: "Drawn from the user's corrections.",
    evidence: [],
    signalRefs: [],
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...(examples ? { examples: examples } : {}),
  };
}

function runHook(files: { profile?: unknown; tasteContext?: unknown; disciplines?: unknown }, payload = ""): { home: string; context: string } {
  const home = makeWarmHookHome();
  if (files.profile !== undefined) writeMuggleDataFile(home, PROFILE_PATH, files.profile);
  if (files.tasteContext !== undefined) writeMuggleDataFile(home, CONTEXT_PATH, files.tasteContext);
  if (files.disciplines !== undefined) writeMuggleDataFile(home, DISCIPLINES_PATH, files.disciplines);
  return { home: home, context: runEnsureElectronAppHook(home, payload) };
}

describe.skipIf(!isBashAvailable)("ensure-electron-app.sh artifact taste", () => {
  it("carries the one rule in a session with no taste profile", () => {
    const { context } = runHook({});

    expect(context).toContain(ARTIFACT_RULE_MARKER);
    expect(context).toContain("`Kept <finding id> (session-instruction | repository-standard | not-a-violation): <why>`");
    expect(context).toContain("consumer EmailDrafting for an email, CodingAgent otherwise; outcome Applied");
    expect(context).toContain("kind ReviewComment, classification draft-edit, discipline Email");
    expect(context).toContain(NO_TASTE_MARKER);
    expect(context).not.toContain("Email taste: before you draft");
    expect(context).not.toContain("Custom taste disciplines:");
  });

  it("names each discipline holding rows and inlines the user-wide Email, Writing and General rows with their examples", () => {
    const { context } = runHook({
      profile: {
        userSection: makeSection([
          makePreference("tp_000000000001", "Lead with what the reader gets", TasteDiscipline.Email, "cold outreach"),
          makePreference("tp_000000000002", "Open a design doc with the problem", TasteDiscipline.Writing),
          makePreference("tp_000000000003", "Name the thing, not this or that", TasteDiscipline.General),
          makePreference("tp_000000000004", "Buttons pair an icon with text", TasteDiscipline.WebUi),
        ]),
        projectSections: { "project-1": makeSection([makePreference("tp_000000000005", "Project-only email line", TasteDiscipline.Email)]) },
      },
      tasteContext: {
        userSection: {
          tp_000000000001: contextEntry("tp_000000000001", { follows: "Your report is ready.", breaks: "Hope you are well." }),
          tp_000000000002: contextEntry("tp_000000000002"),
          tp_000000000003: contextEntry("tp_000000000003"),
          tp_000000000004: contextEntry("tp_000000000004"),
        },
        projectSections: { "project-1": { tp_000000000005: contextEntry("tp_000000000005") } },
      },
    });

    expect(context).toContain("Disciplines with taste:");
    expect(context).toContain("- Writing: documents: docs, specs, design docs");
    expect(context).toContain("- Web UI: web application screens, their layout and copy (rows arrive with your first artifact of it)");
    expect(context).toContain(INLINE_HEADING);
    expect(context).toContain(
      "- Lead with what the reader gets (cold outreach) [tp_000000000001]\n  Follows: Your report is ready.\n  Breaks: Hope you are well.",
    );
    expect(context).toContain("- Open a design doc with the problem (any document) [tp_000000000002]");
    expect(context).toContain("- Name the thing, not this or that (any document) [tp_000000000003]");
    expect(context).not.toContain("Buttons pair an icon with text");
    expect(context).not.toContain("Project-only email line");
    expect(context.indexOf("Lead with what the reader gets")).toBeLessThan(context.indexOf("Open a design doc"));
    expect(context.indexOf("Open a design doc")).toBeLessThan(context.indexOf("Name the thing"));
  });

  it("names where to read the inline disciplines once their rows pass the session bound", () => {
    const longStatement = "Keep every paragraph to the one point it makes ".repeat(10);
    const rowCount = Math.ceil(TASTE_SESSION_INLINE_ROWS_MAX_CHARACTERS / longStatement.length) + 1;
    const preferences = Array.from({ length: rowCount }, (_, rowIndex) =>
      makePreference(`tp_${String(rowIndex).padStart(12, "0")}`, `${longStatement}${rowIndex}`, TasteDiscipline.Writing),
    );
    const { context } = runHook({ profile: { userSection: makeSection(preferences), projectSections: {} } });

    expect(context).toContain(INLINE_POINTER_MARKER);
    expect(context).toContain("(disciplines: [Email, Writing, General])");
    expect(context).not.toContain(INLINE_HEADING);
    expect(context).not.toContain(`${longStatement}0`);
  });

  it("names a custom discipline holding rows by its name, id and covers line", () => {
    const { context } = runHook({
      profile: {
        userSection: makeSection([makePreference("tp_000000000006", "One idea per slide", "td_4f1c2a9b7e03")]),
        projectSections: {},
      },
      disciplines: {
        customDisciplines: [
          {
            id: "td_4f1c2a9b7e03",
            name: "Slide decks",
            coversLine: "presentation slides: layout, text density, chart style",
            createdAt: "2026-12-18T00:00:00.000Z",
            updatedAt: "2026-12-18T00:00:00.000Z",
          },
        ],
      },
    });

    expect(context).toContain(
      "- Slide decks [td_4f1c2a9b7e03]: presentation slides: layout, text density, chart style (read it with muggle-local-taste-profile-get (disciplines: [its id]) before such work)",
    );
    expect(context).not.toContain("One idea per slide");
  });

  it("keeps the rule when the profile cannot be parsed", () => {
    const home = makeWarmHookHome();
    mkdirSync(join(home, ".muggle-ai", "taste"), { recursive: true });
    writeMuggleDataFile(home, PROFILE_PATH, "not a profile");
    const context = runEnsureElectronAppHook(home);

    expect(context).toContain(ARTIFACT_RULE_MARKER);
  });

  it("forgets the rows delivered on first touch when the session's context is compacted", () => {
    const home = makeWarmHookHome();
    const touchedDir = join(home, ".muggle-ai", "taste-check", "session-1.touched");
    mkdirSync(touchedDir, { recursive: true });
    runEnsureElectronAppHook(home, JSON.stringify({ session_id: "session-1", source: "startup" }));
    expect(existsSync(touchedDir)).toBe(true);

    runEnsureElectronAppHook(home, JSON.stringify({ session_id: "session-1", source: "compact" }));

    expect(existsSync(touchedDir)).toBe(false);
  });
});
