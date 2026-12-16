import { describe, it, expect, vi } from "vitest";

import { TasteDiscipline } from "../../../packages/mcps/src/shared/taste-profile/types.js";
import {
  isBashAvailable,
  makeWarmHookHome,
  runEnsureElectronAppHook,
  writeMuggleDataFile,
} from "./ensure-electron-app-hook-harness.js";

// Each case spawns bash plus a node child; contention on a shared runner takes seconds.
vi.setConfig({ testTimeout: 180_000 });

const EMAIL_TASTE_RULE_MARKER = "Email taste: before you draft or revise any email";
const NO_EMAIL_TASTE_MARKER = "No Email taste is recorded yet";
const POINTER_MARKER = "read them with muggle-local-taste-profile-get, discipline Email";
const PROFILE_PATH = "taste/profile.json";

function makePreference(statement: string, discipline: TasteDiscipline, appliesWhen = "cold outreach"): Record<string, unknown> {
  return {
    statement: statement,
    appliesWhen: appliesWhen,
    evidence: [],
    category: "Content",
    discipline: discipline,
    signalCount: 1,
    lastSeenAt: "2026-12-01T00:00:00.000Z",
  };
}

const CONTEXT_PATH = "taste/context.json";

function runHookWithProfile(profile: unknown, tasteContext?: unknown): string {
  const home = makeWarmHookHome();
  if (profile !== undefined) {
    writeMuggleDataFile(home, PROFILE_PATH, profile);
  }
  if (tasteContext !== undefined) {
    writeMuggleDataFile(home, CONTEXT_PATH, tasteContext);
  }
  return runEnsureElectronAppHook(home);
}

describe.skipIf(!isBashAvailable)("ensure-electron-app.sh Email taste", () => {
  it("carries the rule in a session with no taste profile", () => {
    const context = runHookWithProfile(undefined);

    expect(context).toContain(EMAIL_TASTE_RULE_MARKER);
    expect(context).toContain("classification draft-edit, discipline Email");
    expect(context).toContain(NO_EMAIL_TASTE_MARKER);
  });

  it("inlines user-wide Email preferences and leaves other disciplines and projects out", () => {
    const context = runHookWithProfile({
      userSection: {
        distilledAt: "2026-12-01T00:00:00.000Z",
        preferences: [
          makePreference("Lead with what the reader gets", TasteDiscipline.Email),
          makePreference("Buttons pair an icon with text", TasteDiscipline.WebUi),
        ],
      },
      projectSections: {
        "project-1": {
          distilledAt: "2026-12-01T00:00:00.000Z",
          preferences: [makePreference("Project-only email line", TasteDiscipline.Email)],
        },
      },
    });

    expect(context).toContain(EMAIL_TASTE_RULE_MARKER);
    expect(context).toContain("- Lead with what the reader gets (cold outreach)");
    expect(context).not.toContain("Buttons pair an icon with text");
    expect(context).not.toContain("Project-only email line");
    expect(context).not.toContain(NO_EMAIL_TASTE_MARKER);
    expect(context).not.toContain(POINTER_MARKER);
  });

  it("puts each Email preference's examples under it, and none under a preference without them", () => {
    const withExamples = {
      ...makePreference("Open each email with what the reader gains", TasteDiscipline.Email),
      examples: {
        follows: "Your checkout now passes every test we ran.",
        breaks: "I hope this email finds you well. Last week our team...",
      },
    };
    const context = runHookWithProfile({
      userSection: {
        distilledAt: "2026-12-01T00:00:00.000Z",
        preferences: [withExamples, makePreference("Copy sales on every customer email", TasteDiscipline.Email)],
      },
      projectSections: {},
    });

    expect(context).toContain(
      "- Open each email with what the reader gains (cold outreach)\n" +
        "  Follows: Your checkout now passes every test we ran.\n" +
        "  Breaks: I hope this email finds you well. Last week our team...\n" +
        "- Copy sales on every customer email (cold outreach)",
    );
    expect(context.match(/Follows:/g)).toHaveLength(1);
  });

  it("reads a row's examples from its context entry once the profile is split into rows and context", () => {
    const { evidence: _evidence, ...emailRow } = {
      ...makePreference("first sentence: reader gain", TasteDiscipline.Email, "outreach email"),
      id: "tp_00000000e001",
    };
    const context = runHookWithProfile(
      { userSection: { distilledAt: "2026-12-01T00:00:00.000Z", preferences: [emailRow] }, projectSections: {} },
      {
        userSection: {
          tp_00000000e001: {
            preferenceId: "tp_00000000e001",
            context: "Prospect emails opened with pleasantries",
            examples: { follows: "Your checkout now passes every test we ran.", breaks: "I hope this email finds you well." },
            evidence: [],
            signalRefs: [],
          },
        },
        projectSections: {},
      },
    );

    expect(context).toContain(
      "- first sentence: reader gain (outreach email) [tp_00000000e001]\n" +
        "  Follows: Your checkout now passes every test we ran.\n" +
        "  Breaks: I hope this email finds you well.",
    );
  });

  it("inlines every Email preference however long the Email taste runs", () => {
    const longStatement = "Keep the founder's voice plain and specific ".repeat(12);
    const preferences = Array.from({ length: 6 }, (_, index) =>
      makePreference(`${longStatement}${index}`, TasteDiscipline.Email),
    );
    const context = runHookWithProfile({
      userSection: { distilledAt: "2026-12-01T00:00:00.000Z", preferences: preferences },
      projectSections: {},
    });

    expect(context).toContain(EMAIL_TASTE_RULE_MARKER);
    preferences.forEach((_, index) => expect(context).toContain(`- ${longStatement}${index} (cold outreach)`));
    expect(context).not.toContain(POINTER_MARKER);
  });

  it("names each Email preference's id and asks for the applied ids to be recorded", () => {
    const context = runHookWithProfile({
      userSection: {
        distilledAt: "2026-12-01T00:00:00.000Z",
        preferences: [{ ...makePreference("Lead with what the reader gets", TasteDiscipline.Email), id: "tp_0123456789ab" }],
      },
      projectSections: {},
    });

    expect(context).toContain("- Lead with what the reader gets (cold outreach) [tp_0123456789ab]");
    expect(context).toContain("muggle-local-taste-application-record (consumer EmailDrafting, outcome Applied)");
  });

  it("keeps the rule when the profile cannot be parsed", () => {
    const home = makeWarmHookHome();
    writeMuggleDataFile(home, PROFILE_PATH, "not a profile");

    const context = runEnsureElectronAppHook(home);

    expect(context).toContain(EMAIL_TASTE_RULE_MARKER);
    expect(context).toContain(NO_EMAIL_TASTE_MARKER);
  });
});
