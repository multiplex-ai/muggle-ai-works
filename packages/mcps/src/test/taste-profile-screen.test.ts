/** Tests for the pre-upload taste profile screen. */

import { describe, expect, it } from "vitest";

import { TASTE_CAPTURE_PHONE_PATTERNS, TASTE_REDACTION_MARKER } from "../shared/taste-profile/constants.js";
import { isLocalOnlyTastePreference, redactTasteText, screenTasteProfile } from "../shared/taste-profile/taste-profile-screen.js";
import {
  TasteCategory,
  TasteDiscipline,
  TasteSignalKind,
  TasteSubject,
  type ITasteJoinedPreference,
  type ITasteProfile,
} from "../shared/taste-profile/types.js";

function buildProfile(userStatements: string[], projectStatements: string[] = []): ITasteProfile<ITasteJoinedPreference> {
  const toSection = (statements: string[]) => ({
    preferences: statements.map((statement) => ({
      statement: statement,
      appliesWhen: "Error states on any form",
      evidence: [
        {
          kind: TasteSignalKind.ReviewComment,
          excerpt: "Errors belong under the field",
          sourceRef: "multiplex-ai/muggle-ai-ui#797",
          recordedAt: "2026-11-01T00:00:00.000Z",
        },
      ],
      category: TasteCategory.QualityBar,
      discipline: TasteDiscipline.WebUi,
      signalCount: 1,
      lastSeenAt: "2026-11-01T00:00:00.000Z",
    })),
    distilledAt: "2026-11-02T00:00:00.000Z",
  });
  return {
    userSection: toSection(userStatements),
    projectSections: projectStatements.length > 0 ? { p1: toSection(projectStatements) } : {},
  };
}

function screenOne(statement: string): { statement: string; redactionCount: number } {
  const screenResult = screenTasteProfile(buildProfile([statement]), false);
  return {
    statement: screenResult.screenedProfile.userSection!.preferences[0].statement,
    redactionCount: screenResult.redactionCount,
  };
}

describe("isLocalOnlyTastePreference", () => {
  it("decides from the row alone: way-of-working or chat-backed rows stay on the machine", () => {
    expect(isLocalOnlyTastePreference({ subject: TasteSubject.WayOfWorking }, false)).toBe(true);
    expect(isLocalOnlyTastePreference({ subject: TasteSubject.Writing, isChatBacked: true }, false)).toBe(true);
    expect(isLocalOnlyTastePreference({ subject: TasteSubject.Product }, false)).toBe(false);
  });

  it("keeps a chat-backed row local even when its uploaded evidence holds no chat excerpt", () => {
    const chatBackedProfile = buildProfile(["Never say free"]);
    chatBackedProfile.userSection!.preferences[0].isChatBacked = true;

    const screenResult = screenTasteProfile(chatBackedProfile, false);

    expect(screenResult.screenedProfile.userSection?.preferences).toEqual([]);
    expect(screenResult.keptLocalPreferenceCount).toBe(1);
    expect(screenResult.keptLocalChatPreferenceCount).toBe(1);
  });

  it("lets a chat-backed row leave once chat upload is allowed, but never a way-of-working one", () => {
    expect(isLocalOnlyTastePreference({ subject: TasteSubject.Writing, isChatBacked: true }, true)).toBe(false);
    expect(isLocalOnlyTastePreference({ subject: TasteSubject.WayOfWorking }, true)).toBe(true);
    expect(isLocalOnlyTastePreference({ subject: TasteSubject.WayOfWorking, isChatBacked: true }, true)).toBe(true);
  });
});

describe("screenTasteProfile with chat upload", () => {
  function buildChatProfile(): ITasteProfile<ITasteJoinedPreference> {
    const chatProfile = buildProfile(["Product row", "Chat row", "Way-of-working row", "Chat way-of-working row"]);
    const [productRow, chatRow, wayOfWorkingRow, chatWayOfWorkingRow] = chatProfile.userSection!.preferences;
    productRow.subject = TasteSubject.Product;
    Object.assign(chatRow, {
      subject: TasteSubject.Writing,
      isChatBacked: true,
      statement: "Never say free, mail jane.doe@example.com",
      appliesWhen: "Damn pricing copy",
      evidence: [
        {
          kind: TasteSignalKind.ChatChoice,
          excerpt: "don't fucking say free, key sk-abcdefghijklmnop1234",
          recordedAt: "2026-12-11T00:00:00.000Z",
        },
      ],
      examples: { follows: "Available for all plans", breaks: "Free shit for everyone" },
    });
    wayOfWorkingRow.subject = TasteSubject.WayOfWorking;
    Object.assign(chatWayOfWorkingRow, { subject: TasteSubject.WayOfWorking, isChatBacked: true });
    return chatProfile;
  }

  it("keeps chat-derived rows local when chat upload is not allowed", () => {
    const screenResult = screenTasteProfile(buildChatProfile(), false);

    expect(screenResult.screenedProfile.userSection?.preferences.map((preference) => preference.statement)).toEqual(["Product row"]);
    expect(screenResult.keptLocalPreferenceCount).toBe(3);
    expect(screenResult.keptLocalChatPreferenceCount).toBe(1);
  });

  it("uploads a chat-derived row through the same redaction and masking once allowed", () => {
    const screenResult = screenTasteProfile(buildChatProfile(), true);

    const sentPreferences = screenResult.screenedProfile.userSection!.preferences;
    expect(sentPreferences.map((preference) => preference.statement)).toEqual([
      "Product row",
      `Never say free, mail ${TASTE_REDACTION_MARKER}`,
    ]);
    expect(sentPreferences[1].appliesWhen).toBe("D*** pricing copy");
    expect(sentPreferences[1].evidence[0].excerpt).toBe(`don't f****** say free, key ${TASTE_REDACTION_MARKER}`);
    expect(sentPreferences[1].examples).toEqual({ follows: "Available for all plans", breaks: "Free s*** for everyone" });
    expect(screenResult.redactionCount).toBe(5);
    expect(screenResult.keptLocalPreferenceCount).toBe(2);
    expect(screenResult.keptLocalChatPreferenceCount).toBe(0);
  });

  it("strips every way-of-working row, chat-backed or not, when chat upload is allowed", () => {
    const screenResult = screenTasteProfile(buildChatProfile(), true);

    const sentSubjects = screenResult.screenedProfile.userSection!.preferences.map((preference) => preference.subject);
    expect(sentSubjects).not.toContain(TasteSubject.WayOfWorking);
    expect(screenResult.keptLocalPreferenceCount).toBe(2);
  });

  it("counts a chat-derived row without evidence as kept local but not as held back by chat consent", () => {
    const chatProfile = buildChatProfile();
    chatProfile.userSection!.preferences[1].evidence = [];

    const screenResult = screenTasteProfile(chatProfile, false);

    expect(screenResult.keptLocalPreferenceCount).toBe(3);
    expect(screenResult.keptLocalChatPreferenceCount).toBe(0);
  });
});

describe("screenTasteProfile", () => {
  it.each([
    ["an OpenAI-style key", "Use sk-abcdefghijklmnop1234 for tests", "sk-abcdefghijklmnop1234"],
    ["a Stripe key", "Billing uses sk_live_abcdef123456", "sk_live_abcdef123456"],
    ["a GitHub token", "token ghp_abcdefghijklmnopqrstuvwxyz0123", "ghp_abcdefghijklmnopqrstuvwxyz0123"],
    ["an AWS key id", "Deploy as AKIAABCDEFGHIJKLMNOP", "AKIAABCDEFGHIJKLMNOP"],
    ["a JWT", "Send eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.SflKxwRJSMeKKF2QT4", "eyJhbGciOiJIUzI1"],
    ["a bearer token", "Header Bearer abcdefghijklmnop", "abcdefghijklmnop"],
    ["an email", "Ask jane.doe@example.com before merging", "jane.doe@example.com"],
    ["a password pair", "Log in with password=hunter22", "hunter22"],
    ["an api_key pair", "Set api_key: abc123", "abc123"],
    ["credentials in a URL", "DB at postgres://admin:s3cret@db.local/app", "s3cret"],
    ["a long mixed token", "Seed a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6 first", "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6"],
  ])("redacts %s", (_label, statement, secretSpan) => {
    const screened = screenOne(statement);
    expect(screened.statement).not.toContain(secretSpan);
    expect(screened.statement).toContain(TASTE_REDACTION_MARKER);
    expect(screened.redactionCount).toBeGreaterThanOrEqual(1);
  });

  it("redacts a private key block as one span", () => {
    const screened = screenOne(
      "Never commit -----BEGIN RSA PRIVATE KEY-----\nMIIEow1234abcd\n-----END RSA PRIVATE KEY----- again",
    );
    expect(screened.statement).toBe(`Never commit ${TASTE_REDACTION_MARKER} again`);
    expect(screened.redactionCount).toBe(1);
  });

  it("counts a token inside a key=value pair once", () => {
    const screened = screenOne("token=ghp_abcdefghijklmnopqrstuvwxyz0123 is wrong");
    expect(screened.statement).toBe(`${TASTE_REDACTION_MARKER} is wrong`);
    expect(screened.redactionCount).toBe(1);
  });

  it("leaves ordinary taste untouched", () => {
    const screened = screenOne("Primary buttons sit bottom-right and use sentence case; errors appear inline under the field.");
    expect(screened.statement).toBe("Primary buttons sit bottom-right and use sentence case; errors appear inline under the field.");
    expect(screened.redactionCount).toBe(0);
  });

  it("screens every section, sums the count and does not modify the input", () => {
    const profile = buildProfile(["mail a@b.co"], ["mail c@d.io", "and e@f.org"]);
    const screenResult = screenTasteProfile(profile, false);

    expect(screenResult.redactionCount).toBe(3);
    expect(screenResult.screenedProfile.projectSections.p1.preferences.map((preference) => preference.statement)).toEqual([
      `mail ${TASTE_REDACTION_MARKER}`,
      `and ${TASTE_REDACTION_MARKER}`,
    ]);
    expect(profile.userSection!.preferences[0].statement).toBe("mail a@b.co");
  });

  it("screens the context, evidence excerpts and evidence sources too", () => {
    const profile = buildProfile(["Errors appear inline"]);
    const preference = profile.userSection!.preferences[0];
    preference.appliesWhen = "Signup form at https://admin:hunter22@staging.example.com";
    preference.evidence = [
      { ...preference.evidence[0], excerpt: "ask ops@example.com, errors go inline", sourceRef: "token=abcdefgh12345678" },
    ];

    const screenResult = screenTasteProfile(profile, false);
    const screenedPreference = screenResult.screenedProfile.userSection!.preferences[0];

    expect(screenedPreference.appliesWhen).toBe(`Signup form at ${TASTE_REDACTION_MARKER}`);
    expect(screenedPreference.evidence[0].excerpt).toBe(`ask ${TASTE_REDACTION_MARKER}, errors go inline`);
    expect(screenedPreference.evidence[0].sourceRef).toBe(TASTE_REDACTION_MARKER);
    expect(screenResult.redactionCount).toBe(3);
    expect(preference.evidence[0].excerpt).toBe("ask ops@example.com, errors go inline");
  });

  it("redacts and masks examples like evidence excerpts, leaving the local words", () => {
    const profile = buildProfile(["Errors appear inline"]);
    const preference = profile.userSection!.preferences[0];
    preference.examples = { follows: "Email is required, shown under the field", breaks: "Shit, mail ops@example.com" };

    const screenResult = screenTasteProfile(profile, false);
    const screenedPreference = screenResult.screenedProfile.userSection!.preferences[0];

    expect(screenedPreference.examples).toEqual({
      follows: "Email is required, shown under the field",
      breaks: `S***, mail ${TASTE_REDACTION_MARKER}`,
    });
    expect(screenResult.redactionCount).toBe(2);
    expect(preference.examples?.breaks).toBe("Shit, mail ops@example.com");
  });

  it("leaves a preference without examples without them", () => {
    const screenResult = screenTasteProfile(buildProfile(["Errors appear inline"]), false);
    expect(screenResult.screenedProfile.userSection!.preferences[0]).not.toHaveProperty("examples");
  });

  it("masks profanity in what is uploaded, keeping its length, the source and the local words", () => {
    const profile = buildProfile(["No fucking drafts"]);
    const preference = profile.userSection!.preferences[0];
    preference.appliesWhen = "Whenever the bullshit PR is opened";
    preference.evidence = [{ ...preference.evidence[0], excerpt: "WTF, this is Shit", sourceRef: "octo/damn#4" }];

    const screenResult = screenTasteProfile(profile, false);
    const screenedPreference = screenResult.screenedProfile.userSection!.preferences[0];

    expect(screenedPreference.statement).toBe("No f****** drafts");
    expect(screenedPreference.appliesWhen).toBe("Whenever the b******* PR is opened");
    expect(screenedPreference.evidence[0].excerpt).toBe("W**, this is S***");
    expect(screenedPreference.evidence[0].sourceRef).toBe("octo/damn#4");
    expect(screenResult.redactionCount).toBe(4);
    expect(preference.evidence[0].excerpt).toBe("WTF, this is Shit");
  });

  it.each([
    "Assert the class passes, then assess the assets",
    "Scunthorpe, shiitake and Dickens stay",
    "Scrap the crapaud and the passage",
  ])("masks nothing in %s", (statement) => {
    expect(screenOne(statement)).toEqual({ statement: statement, redactionCount: 0 });
  });

  it("keeps a null user section null", () => {
    const screenResult = screenTasteProfile({ userSection: null, projectSections: {} }, false);
    expect(screenResult).toEqual({
      screenedProfile: { userSection: null, projectSections: {} },
      redactionCount: 0,
      keptLocalPreferenceCount: 0,
      keptLocalChatPreferenceCount: 0,
    });
  });
});

describe("redactTasteText", () => {
  it("redacts the upload patterns and counts them", () => {
    expect(redactTasteText("mail jane.doe@example.com or use password=hunter22")).toEqual({
      redactedText: `mail ${TASTE_REDACTION_MARKER} or use ${TASTE_REDACTION_MARKER}`,
      redactionCount: 2,
    });
  });

  it.each([
    ["an international number", "call +1 415 555 0123 today", "415 555 0123"],
    ["a compact international number", "text +447700900123", "447700900123"],
    ["a bracketed area code", "ring (415) 555-0123", "555-0123"],
    ["a dashed number", "ring 415-555-0123", "555-0123"],
  ])("redacts %s when capture adds the phone patterns", (_label, spokenText, phoneSpan) => {
    const redaction = redactTasteText(spokenText, TASTE_CAPTURE_PHONE_PATTERNS);

    expect(redaction.redactedText).not.toContain(phoneSpan);
    expect(redaction.redactedText).toContain(TASTE_REDACTION_MARKER);
  });

  it.each(["shipped 2026-12-03 at 14:05", "bump to 1.25.11 and 5.38.0", "made +12 -4 changes", "limit is 1500000000 tokens"])(
    "leaves non-phone digits alone in %s",
    (spokenText) => {
      expect(redactTasteText(spokenText, TASTE_CAPTURE_PHONE_PATTERNS).redactedText).toBe(spokenText);
    },
  );

  it("leaves upload screening of phone numbers unchanged", () => {
    expect(screenOne("ring 415-555-0123").redactionCount).toBe(0);
  });
});
