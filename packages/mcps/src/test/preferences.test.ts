/**
 * Tests for the preferences type system and constants.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { fileURLToPath } from "node:url";

import {
  PreferenceKey,
  PreferenceValue,
} from "../shared/preferences-types.js";
import { ProjectPreferencesReconcileOutcome } from "../shared/project-preferences-reconcile-types.js";
import { PreferencesResetInputSchema, PreferencesSetInputSchema } from "../mcp/local/contracts/preferences-schemas.js";
import { WATCHER_LIFETIME_SECONDS } from "../shared/watcher-lifetime-constants.js";
import { CATCH_UP_REBASE_BUDGET } from "../shared/catch-up-rebase-constants.js";
import {
  DEFAULT_PREFERENCES,
  PREFERENCE_ALLOWED_VALUES,
  PREFERENCES_FILE_NAME,
  PREFERENCES_SCHEMA,
  PREFERENCES_VERSION,
} from "../shared/preferences-constants.js";

import {
  reconcileProjectPreferences,
  resolvePreferences,
  writePreferences,
  writePreferencesWithMetadata,
  removeSeededDefaults,
  resetPreference,
  isFirstRun,
  validatePreference,
  formatPreferencesOneLiner,
} from "../shared/preferences-service.js";

const SHIPPED_DEFAULTS_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "plugin",
  "config",
  "preference-defaults.json",
);

describe("PreferenceKey enum", () => {
  it("has exactly 43 keys", () => {
    const keys = Object.values(PreferenceKey);
    expect(keys).toHaveLength(43);
  });

  it("contains all expected keys", () => {
    expect(PreferenceKey.AutoLogin).toBe("autoLogin");
    expect(PreferenceKey.AutoSelectProject).toBe("autoSelectProject");
    expect(PreferenceKey.AutoSelectLocalHost).toBe("autoSelectLocalHost");
    expect(PreferenceKey.ShowElectronBrowser).toBe("showElectronBrowser");
    expect(PreferenceKey.OpenTestResultsAfterRun).toBe("openTestResultsAfterRun");
    expect(PreferenceKey.DefaultExecutionMode).toBe("defaultExecutionMode");
    expect(PreferenceKey.SuggestRelatedUseCases).toBe("suggestRelatedUseCases");
    expect(PreferenceKey.SuggestRelatedTestCases).toBe("suggestRelatedTestCases");
    expect(PreferenceKey.AutoDetectChanges).toBe("autoDetectChanges");
    expect(PreferenceKey.PostPRVisualWalkthrough).toBe("postPRVisualWalkthrough");
    expect(PreferenceKey.AutoCreatePR).toBe("autoCreatePR");
    expect(PreferenceKey.CheckForUpdates).toBe("checkForUpdates");
    expect(PreferenceKey.VerboseOutput).toBe("verboseOutput");
    expect(PreferenceKey.AutoUseWorktree).toBe("autoUseWorktree");
    expect(PreferenceKey.AutoRebase).toBe("autoRebase");
    expect(PreferenceKey.AutoCleanup).toBe("autoCleanup");
    expect(PreferenceKey.AutoE2ETest).toBe("autoE2ETest");
    expect(PreferenceKey.AutoResolveConflicts).toBe("autoResolveConflicts");
    expect(PreferenceKey.AutoReuseValidationContext).toBe("autoReuseValidationContext");
    expect(PreferenceKey.AutoRouteBuildToMuggleDo).toBe("autoRouteBuildToMuggleDo");
    expect(PreferenceKey.AutoWatchPR).toBe("autoWatchPR");
    expect(PreferenceKey.AutoInstallCiWorkflow).toBe("autoInstallCiWorkflow");
    expect(PreferenceKey.ReusePreparePlan).toBe("reusePreparePlan");
    expect(PreferenceKey.FrontloadQuestions).toBe("frontloadQuestions");
    expect(PreferenceKey.DecisionChannel).toBe("decisionChannel");
    expect(PreferenceKey.DecisionDocument).toBe("decisionDocument");
    expect(PreferenceKey.TasteProfileUpload).toBe("tasteProfileUpload");
    expect(PreferenceKey.TasteChatCapture).toBe("tasteChatCapture");
    expect(PreferenceKey.TasteChatUpload).toBe("tasteChatUpload");
    expect(PreferenceKey.TasteReviewCollection).toBe("tasteReviewCollection");
    expect(PreferenceKey.AutoRunInBackground).toBe("autoRunInBackground");
    expect(PreferenceKey.AutoBuildAfterDesign).toBe("autoBuildAfterDesign");
    expect(PreferenceKey.WatcherLifetime).toBe("watcherLifetime");
    expect(PreferenceKey.MaxCatchUpRebases).toBe("maxCatchUpRebases");
    expect(PreferenceKey.WatchRestoreSessions).toBe("watchRestoreSessions");
    expect(PreferenceKey.WatchRelinkRemoteControl).toBe("watchRelinkRemoteControl");
    expect(PreferenceKey.WatchAlignTitles).toBe("watchAlignTitles");
    expect(PreferenceKey.WatchArmPullRequests).toBe("watchArmPullRequests");
    expect(PreferenceKey.WatchRestartReapedWork).toBe("watchRestartReapedWork");
    expect(PreferenceKey.WatchNudgeSessions).toBe("watchNudgeSessions");
    expect(PreferenceKey.WatchMonitorLocalE2e).toBe("watchMonitorLocalE2e");
  });
});

describe("PreferenceValue enum", () => {
  it("has exactly 16 values (always/ask/never + local/remote + 1d/7d + 10/20/50 + chat/document + auto/spec/pr/ticket)", () => {
    expect(Object.values(PreferenceValue)).toHaveLength(16);
  });

  it("contains always, ask, never, local, remote, 1d, 7d, 10, 20, 50", () => {
    expect(PreferenceValue.Always).toBe("always");
    expect(PreferenceValue.Ask).toBe("ask");
    expect(PreferenceValue.Never).toBe("never");
    expect(PreferenceValue.Local).toBe("local");
    expect(PreferenceValue.Remote).toBe("remote");
    expect(PreferenceValue.OneDay).toBe("1d");
    expect(PreferenceValue.SevenDays).toBe("7d");
    expect(PreferenceValue.TenRebases).toBe("10");
    expect(PreferenceValue.TwentyRebases).toBe("20");
    expect(PreferenceValue.FiftyRebases).toBe("50");
    expect(PreferenceValue.Chat).toBe("chat");
    expect(PreferenceValue.Document).toBe("document");
    expect(PreferenceValue.Auto).toBe("auto");
    expect(PreferenceValue.Spec).toBe("spec");
    expect(PreferenceValue.Pr).toBe("pr");
  });
});

describe("PREFERENCE_ALLOWED_VALUES", () => {
  it("has an entry for every PreferenceKey", () => {
    for (const key of Object.values(PreferenceKey)) {
      expect(PREFERENCE_ALLOWED_VALUES[key]).toBeDefined();
      expect(PREFERENCE_ALLOWED_VALUES[key].length).toBeGreaterThan(0);
    }
  });

  it("uses always/ask/never for most keys", () => {
    const usual = [PreferenceValue.Always, PreferenceValue.Ask, PreferenceValue.Never];
    expect(PREFERENCE_ALLOWED_VALUES[PreferenceKey.AutoLogin]).toEqual(usual);
    expect(PREFERENCE_ALLOWED_VALUES[PreferenceKey.VerboseOutput]).toEqual(usual);
    expect(PREFERENCE_ALLOWED_VALUES[PreferenceKey.CheckForUpdates]).toEqual(usual);
  });

  it("uses always/never for frontloadQuestions — no ask", () => {
    expect(PREFERENCE_ALLOWED_VALUES[PreferenceKey.FrontloadQuestions]).toEqual([
      PreferenceValue.Always,
      PreferenceValue.Never,
    ]);
  });

  it("uses ask/never for chatQuestions — no always", () => {
    expect(PREFERENCE_ALLOWED_VALUES[PreferenceKey.ChatQuestions]).toEqual([PreferenceValue.Ask, PreferenceValue.Never]);
  });

  it("uses chat/document for decisionChannel", () => {
    expect(PREFERENCE_ALLOWED_VALUES[PreferenceKey.DecisionChannel]).toEqual([
      PreferenceValue.Chat,
      PreferenceValue.Document,
    ]);
  });

  it("uses auto/spec/pr/ticket for decisionDocument", () => {
    expect(PREFERENCE_ALLOWED_VALUES[PreferenceKey.DecisionDocument]).toEqual([
      PreferenceValue.Auto,
      PreferenceValue.Spec,
      PreferenceValue.Pr,
      PreferenceValue.Ticket,
    ]);
  });

  it("uses local/remote/ask for defaultExecutionMode", () => {
    expect(PREFERENCE_ALLOWED_VALUES[PreferenceKey.DefaultExecutionMode]).toEqual([
      PreferenceValue.Local,
      PreferenceValue.Remote,
      PreferenceValue.Ask,
    ]);
  });
});

describe("DEFAULT_PREFERENCES", () => {
  it("has an entry for every PreferenceKey", () => {
    for (const key of Object.values(PreferenceKey)) {
      expect(DEFAULT_PREFERENCES).toHaveProperty(key);
    }
  });

  it("defaults to max automation (always) except the keys with their own vocabulary", () => {
    const exceptions: Partial<Record<string, PreferenceValue>> = {
      [PreferenceKey.DefaultExecutionMode]: PreferenceValue.Local,
      [PreferenceKey.VerboseOutput]: PreferenceValue.Never,
      [PreferenceKey.AutoInstallCiWorkflow]: PreferenceValue.Ask,
      [PreferenceKey.AutoInstallWatchService]: PreferenceValue.Ask,
      [PreferenceKey.ChatQuestions]: PreferenceValue.Ask,
      [PreferenceKey.DecisionChannel]: PreferenceValue.Document,
      [PreferenceKey.DecisionDocument]: PreferenceValue.Auto,
      [PreferenceKey.TasteProfileUpload]: PreferenceValue.Ask,
      [PreferenceKey.TasteChatCapture]: PreferenceValue.Ask,
      [PreferenceKey.TasteChatUpload]: PreferenceValue.Ask,
      [PreferenceKey.TasteReviewCollection]: PreferenceValue.Ask,
      [PreferenceKey.AutoRunInBackground]: PreferenceValue.Ask,
      [PreferenceKey.WatchRestoreSessions]: PreferenceValue.Ask,
      [PreferenceKey.WatchAlignTitles]: PreferenceValue.Ask,
      [PreferenceKey.WatchArmPullRequests]: PreferenceValue.Ask,
      [PreferenceKey.WatchRestartReapedWork]: PreferenceValue.Ask,
      [PreferenceKey.WatchNudgeSessions]: PreferenceValue.Ask,
      [PreferenceKey.WatchMonitorLocalE2e]: PreferenceValue.Ask,
      [PreferenceKey.WatcherLifetime]: PreferenceValue.SevenDays,
      [PreferenceKey.MaxCatchUpRebases]: PreferenceValue.TwentyRebases,
    };
    for (const [key, value] of Object.entries(DEFAULT_PREFERENCES)) {
      const expected = exceptions[key] ?? PreferenceValue.Always;
      expect(value, `DEFAULT_PREFERENCES.${key}`).toBe(expected);
    }
  });
});

describe("decision channel defaults", () => {
  it("decisionChannel defaults to document", () => {
    expect(DEFAULT_PREFERENCES[PreferenceKey.DecisionChannel]).toBe("document");
  });

  it("decisionDocument defaults to auto", () => {
    expect(DEFAULT_PREFERENCES[PreferenceKey.DecisionDocument]).toBe("auto");
  });
});

describe("PREFERENCES_SCHEMA", () => {
  it("has a description for every PreferenceKey", () => {
    for (const key of Object.values(PreferenceKey)) {
      expect(PREFERENCES_SCHEMA[key]).toBeDefined();
      expect(PREFERENCES_SCHEMA[key].description).toBeTruthy();
    }
  });
});

describe("constants", () => {
  it("exports correct file name", () => {
    expect(PREFERENCES_FILE_NAME).toBe("preferences.json");
  });

  it("exports version 1", () => {
    expect(PREFERENCES_VERSION).toBe(1);
  });
});

describe("PreferencesService", () => {
  let tempDir: string;
  let globalDir: string;
  let projectDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-prefs-test-"));
    globalDir = path.join(tempDir, "global", ".muggle-ai");
    projectDir = path.join(tempDir, "project");
    fs.mkdirSync(globalDir, { recursive: true });
    fs.mkdirSync(projectDir, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  describe("isFirstRun", () => {
    it("returns true when no preferences file exists", () => {
      expect(isFirstRun(globalDir)).toBe(true);
    });

    it("returns false when preferences file exists", () => {
      const filePath = path.join(globalDir, "preferences.json");
      fs.writeFileSync(filePath, JSON.stringify({ version: 1, preferences: {} }));
      expect(isFirstRun(globalDir)).toBe(false);
    });
  });

  function writeGlobalPreferences(prefs: Record<string, string>): void {
    fs.writeFileSync(
      path.join(globalDir, "preferences.json"),
      JSON.stringify({ version: 1, preferences: prefs }),
    );
  }

  function writeLegacyProjectPreferences(prefs: Record<string, string>): void {
    const dir = path.join(projectDir, ".muggle-ai");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "preferences.json"),
      JSON.stringify({ version: 1, preferences: prefs }),
    );
  }

  function readGlobalPreferencesFile(): Record<string, unknown> {
    return JSON.parse(fs.readFileSync(path.join(globalDir, "preferences.json"), "utf-8"));
  }

  describe("resolvePreferences", () => {
    it("returns defaults when no global file exists", () => {
      expect(resolvePreferences(globalDir)).toEqual(DEFAULT_PREFERENCES);
    });

    it("overlays the global file on defaults", () => {
      writeGlobalPreferences({ autoLogin: "never" });
      const resolved = resolvePreferences(globalDir);
      expect(resolved.autoLogin).toBe("never"); // saved value overrides the default
      expect(resolved.autoSelectProject).toBe("always"); // unsaved key falls back to default
    });

    it("ignores a project preferences file", () => {
      writeGlobalPreferences({ autoLogin: "always" });
      writeLegacyProjectPreferences({ autoLogin: "never" });
      expect(resolvePreferences(globalDir).autoLogin).toBe("always");
    });
  });

  describe("writePreferences", () => {
    it("writes the global preferences file", () => {
      writePreferences({ autoLogin: "always" }, globalDir);
      const file = readGlobalPreferencesFile();
      expect(file.version).toBe(1);
      expect((file.preferences as Record<string, string>).autoLogin).toBe("always");
    });

    it("merges over keys already on disk", () => {
      writeGlobalPreferences({ verboseOutput: "always" });
      writePreferences({ autoLogin: "never" }, globalDir);
      expect(readGlobalPreferencesFile().preferences).toEqual({
        verboseOutput: "always",
        autoLogin: "never",
      });
    });
  });

  describe("resetPreference", () => {
    it("removes a single key from global file", () => {
      writeGlobalPreferences({ autoLogin: "always", verboseOutput: "never" });
      resetPreference("autoLogin", globalDir);
      const saved = readGlobalPreferencesFile().preferences as Record<string, string>;
      expect(saved.autoLogin).toBeUndefined();
      expect(saved.verboseOutput).toBe("never");
    });

    it("resets entire file when no key provided", () => {
      writeGlobalPreferences({ autoLogin: "always" });
      resetPreference(undefined, globalDir);
      expect(readGlobalPreferencesFile().preferences).toEqual({});
    });
  });

  describe("removeSeededDefaults", () => {
    function writePreferencesFileBlocks(blocks: Record<string, unknown>): void {
      fs.writeFileSync(path.join(globalDir, "preferences.json"), JSON.stringify({ version: 1, ...blocks }));
    }

    it("creates the file with no preference in it on a first run", () => {
      expect(removeSeededDefaults(globalDir)).toEqual([]);
      expect(readGlobalPreferencesFile().preferences).toEqual({});
      expect(resolvePreferences(globalDir)).toEqual(DEFAULT_PREFERENCES);
    });

    it("drops the defaults an earlier setup seeded and keeps what differs, with every other block", () => {
      writePreferencesFileBlocks({
        preferences: { ...DEFAULT_PREFERENCES, autoLogin: "never" },
        llmEnv: { MUGGLE_LLM_MODEL: "local-model" },
      });

      const removedKeys = removeSeededDefaults(globalDir);

      expect(removedKeys).toContain(PreferenceKey.AutoWatchPR);
      expect(readGlobalPreferencesFile()).toMatchObject({
        preferences: { autoLogin: "never" },
        llmEnv: { MUGGLE_LLM_MODEL: "local-model" },
      });
      expect(readGlobalPreferencesFile().preferences).toEqual({ autoLogin: "never" });
    });

    it("keeps every value of a user who answered the walkthrough", () => {
      writePreferencesFileBlocks({ preferences: DEFAULT_PREFERENCES, onboardingCompletedAt: "2026-01-01T00:00:00.000Z" });
      expect(removeSeededDefaults(globalDir)).toEqual([]);
      expect(readGlobalPreferencesFile().preferences).toEqual(DEFAULT_PREFERENCES);
    });

    it("drops the seeded defaults of a user who declined the walkthrough until it retired", () => {
      writePreferencesFileBlocks({
        preferences: DEFAULT_PREFERENCES,
        onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
        onboardingOfferCount: 3,
      });
      removeSeededDefaults(globalDir);
      expect(readGlobalPreferencesFile().preferences).toEqual({});
    });

    it("keeps a default-valued choice saved after the removal", () => {
      removeSeededDefaults(globalDir);
      writePreferences({ autoWatchPR: "always" }, globalDir);
      expect(removeSeededDefaults(globalDir)).toEqual([]);
      expect(readGlobalPreferencesFile().preferences).toEqual({ autoWatchPR: "always" });
    });

    it("keeps a default-valued choice saved before setup ever ran", () => {
      writePreferences({ autoWatchPR: "always" }, globalDir);
      expect(removeSeededDefaults(globalDir)).toEqual([]);
      expect(readGlobalPreferencesFile().preferences).toEqual({ autoWatchPR: "always" });
    });

    it("keeps a default-valued choice saved with metadata into a file another writer created", () => {
      writePreferencesFileBlocks({ telemetryEnabled: true });
      writePreferencesWithMetadata({ autoWatchPR: "always" }, {}, globalDir);
      removeSeededDefaults(globalDir);
      expect(readGlobalPreferencesFile()).toMatchObject({ preferences: { autoWatchPR: "always" }, telemetryEnabled: true });
    });

    it("leaves a file it cannot parse as it is", () => {
      const filePath = path.join(globalDir, "preferences.json");
      fs.writeFileSync(filePath, "{ not json");
      expect(removeSeededDefaults(globalDir)).toEqual([]);
      expect(fs.readFileSync(filePath, "utf-8")).toBe("{ not json");
    });
  });

  describe("reconcileProjectPreferences", () => {
    it("reports no action when the project has no preferences file", () => {
      writeGlobalPreferences({ autoLogin: "never" });
      const report = reconcileProjectPreferences(projectDir, globalDir);
      expect(report.outcome).toBe(ProjectPreferencesReconcileOutcome.NoAction);
      expect(report.shadowedKeys).toEqual([]);
    });

    it("copies the project file forward when no global file exists", () => {
      writeLegacyProjectPreferences({ autoLogin: "never", verboseOutput: "always" });

      const report = reconcileProjectPreferences(projectDir, globalDir);

      expect(report.outcome).toBe(ProjectPreferencesReconcileOutcome.CopiedToGlobal);
      expect(report.shadowedKeys).toEqual([]);
      expect(readGlobalPreferencesFile().preferences).toEqual({
        autoLogin: "never",
        verboseOutput: "always",
      });
      expect(resolvePreferences(globalDir).autoLogin).toBe("never");
    });

    it("leaves the project file on disk after copying it forward", () => {
      writeLegacyProjectPreferences({ autoLogin: "never" });
      reconcileProjectPreferences(projectDir, globalDir);
      const report = reconcileProjectPreferences(projectDir, globalDir);
      expect(fs.existsSync(report.projectFilePath)).toBe(true);
    });

    it("never merges into an existing global file — it reports the shadowed keys instead", () => {
      writeGlobalPreferences({ autoLogin: "always" });
      writeLegacyProjectPreferences({ autoLogin: "never", showElectronBrowser: "never" });

      const report = reconcileProjectPreferences(projectDir, globalDir);

      expect(report.outcome).toBe(ProjectPreferencesReconcileOutcome.KeysShadowed);
      expect(report.shadowedKeys).toEqual([
        PreferenceKey.AutoLogin,
        PreferenceKey.ShowElectronBrowser,
      ]);
      expect(readGlobalPreferencesFile().preferences).toEqual({ autoLogin: "always" });
      expect(resolvePreferences(globalDir).autoLogin).toBe("always");
    });

    it("omits project keys that already match the resolved global value", () => {
      writeGlobalPreferences({ autoLogin: "never" });
      writeLegacyProjectPreferences({
        autoLogin: "never",
        autoSelectProject: "always", // equals the default, so nothing changes
        verboseOutput: "always",
      });

      const report = reconcileProjectPreferences(projectDir, globalDir);

      expect(report.shadowedKeys).toEqual([PreferenceKey.VerboseOutput]);
    });

    it("reports no action when every project key already matches", () => {
      writeGlobalPreferences({ autoLogin: "never" });
      writeLegacyProjectPreferences({ autoLogin: "never" });
      const report = reconcileProjectPreferences(projectDir, globalDir);
      expect(report.outcome).toBe(ProjectPreferencesReconcileOutcome.NoAction);
      expect(report.shadowedKeys).toEqual([]);
    });
  });

  describe("validatePreference", () => {
    it("accepts valid key and value (always/ask/never keys)", () => {
      expect(validatePreference("autoLogin", "always")).toBe(true);
      expect(validatePreference("verboseOutput", "never")).toBe(true);
      expect(validatePreference("autoLogin", "ask")).toBe(true);
    });

    it("accepts local/remote/ask for defaultExecutionMode", () => {
      expect(validatePreference("defaultExecutionMode", "local")).toBe(true);
      expect(validatePreference("defaultExecutionMode", "remote")).toBe(true);
      expect(validatePreference("defaultExecutionMode", "ask")).toBe(true);
    });

    it("rejects always/never for defaultExecutionMode", () => {
      expect(validatePreference("defaultExecutionMode", "always")).toBe(false);
      expect(validatePreference("defaultExecutionMode", "never")).toBe(false);
    });

    it("rejects local/remote for keys that don't accept them", () => {
      expect(validatePreference("autoLogin", "local")).toBe(false);
      expect(validatePreference("verboseOutput", "remote")).toBe(false);
    });

    it("accepts always/never and rejects ask for frontloadQuestions", () => {
      expect(validatePreference("frontloadQuestions", "always")).toBe(true);
      expect(validatePreference("frontloadQuestions", "never")).toBe(true);
      expect(validatePreference("frontloadQuestions", "ask")).toBe(false);
    });

    it("resolves frontloadQuestions to always when unset", () => {
      expect(DEFAULT_PREFERENCES[PreferenceKey.FrontloadQuestions]).toBe(PreferenceValue.Always);
    });

    it("accepts always/ask/never for autoRunInBackground and rejects anything else", () => {
      expect(validatePreference("autoRunInBackground", "always")).toBe(true);
      expect(validatePreference("autoRunInBackground", "ask")).toBe(true);
      expect(validatePreference("autoRunInBackground", "never")).toBe(true);
      expect(validatePreference("autoRunInBackground", "local")).toBe(false);
    });

    it("keeps the Muggle Watch capabilities off until the user opts in, except Remote Control relinking, which ran before it had a switch", () => {
    const capabilityKeys = [
      PreferenceKey.WatchRestoreSessions,
      PreferenceKey.WatchAlignTitles,
      PreferenceKey.WatchArmPullRequests,
      PreferenceKey.WatchRestartReapedWork,
      PreferenceKey.WatchNudgeSessions,
      PreferenceKey.WatchMonitorLocalE2e,
    ];
    for (const key of capabilityKeys) {
      expect(DEFAULT_PREFERENCES[key], key).toBe(PreferenceValue.Ask);
      expect(PREFERENCE_ALLOWED_VALUES[key], key).toEqual([PreferenceValue.Always, PreferenceValue.Ask, PreferenceValue.Never]);
    }
    expect(DEFAULT_PREFERENCES[PreferenceKey.WatchRelinkRemoteControl]).toBe(PreferenceValue.Always);
  });

  it("asks per run for autoRunInBackground when unset, so moving a run to the background is the user's choice", () => {
      expect(DEFAULT_PREFERENCES[PreferenceKey.AutoRunInBackground]).toBe(PreferenceValue.Ask);
    });

    it("accepts always/ask/never for autoBuildAfterDesign and rejects anything else", () => {
      expect(validatePreference("autoBuildAfterDesign", "always")).toBe(true);
      expect(validatePreference("autoBuildAfterDesign", "ask")).toBe(true);
      expect(validatePreference("autoBuildAfterDesign", "never")).toBe(true);
      expect(validatePreference("autoBuildAfterDesign", "local")).toBe(false);
    });

    it("starts the build of a merged design when autoBuildAfterDesign is unset, since the merge approved it", () => {
      expect(DEFAULT_PREFERENCES[PreferenceKey.AutoBuildAfterDesign]).toBe(PreferenceValue.Always);
    });

    it("rejects invalid key", () => {
      expect(validatePreference("notAKey", "always")).toBe(false);
    });

    it("rejects invalid value", () => {
      expect(validatePreference("autoLogin", "sometimes")).toBe(false);
    });
  });

  describe("formatPreferencesOneLiner", () => {
    it("formats all preferences into a compact string", () => {
      const result = formatPreferencesOneLiner(DEFAULT_PREFERENCES);
      expect(result).toContain("autoLogin=always");
      expect(result).toContain("verboseOutput=never");
      expect(result).toContain("defaultExecutionMode=local");
    });
  });
});

describe("PreferencesResetInputSchema", () => {
  it("takes one key, or none to reset them all", () => {
    expect(PreferencesResetInputSchema.parse({ key: "autoWatchPR" })).toEqual({ key: "autoWatchPR" });
    expect(PreferencesResetInputSchema.parse({})).toEqual({});
  });

  it("rejects an unknown key and any other argument", () => {
    expect(() => PreferencesResetInputSchema.parse({ key: "badKey" })).toThrow();
    expect(() => PreferencesResetInputSchema.parse({ key: "autoLogin", value: "ask" })).toThrow();
  });
});

describe("PreferencesSetInputSchema", () => {
  it("accepts valid input", () => {
    const result = PreferencesSetInputSchema.parse({
      key: "autoLogin",
      value: "always",
    });
    expect(result.key).toBe("autoLogin");
    expect(result.value).toBe("always");
  });

  it("rejects a scope argument left over from the per-project era", () => {
    // Stripping it would apply a preference the caller scoped to one project
    // across every project instead — the opposite of what was asked.
    expect(() =>
      PreferencesSetInputSchema.parse({
        key: "autoLogin",
        value: "never",
        scope: "project",
        cwd: "/some/path",
      }),
    ).toThrow(/scope and cwd are no longer accepted/);
  });

  it("still reports a field error against the field, not the object", () => {
    // The object-level message must not swallow ordinary validation failures.
    expect(() =>
      PreferencesSetInputSchema.parse({ key: "autoLogin", value: "banana" }),
    ).toThrow(/banana|not allowed|expected/i);
  });

  it("rejects invalid key", () => {
    expect(() =>
      PreferencesSetInputSchema.parse({ key: "badKey", value: "always" }),
    ).toThrow();
  });

  it("rejects invalid value", () => {
    expect(() =>
      PreferencesSetInputSchema.parse({ key: "autoLogin", value: "sometimes" }),
    ).toThrow();
  });

  it("accepts local/remote for defaultExecutionMode", () => {
    expect(
      PreferencesSetInputSchema.parse({ key: "defaultExecutionMode", value: "local" }).value,
    ).toBe("local");
    expect(
      PreferencesSetInputSchema.parse({ key: "defaultExecutionMode", value: "remote" }).value,
    ).toBe("remote");
  });

  it("accepts chat and document for decisionChannel", () => {
    expect(PreferencesSetInputSchema.parse({ key: "decisionChannel", value: "chat" }).value).toBe("chat");
    expect(PreferencesSetInputSchema.parse({ key: "decisionChannel", value: "document" }).value).toBe("document");
  });

  it("accepts auto, spec, pr and ticket for decisionDocument", () => {
    for (const value of ["auto", "spec", "pr", "ticket"]) {
      expect(PreferencesSetInputSchema.parse({ key: "decisionDocument", value }).value).toBe(value);
    }
  });

  it("preferences-set rejects decisionChannel=im", () => {
    expect(() => PreferencesSetInputSchema.parse({ key: "decisionChannel", value: "im" })).toThrow();
  });

  it("preferences-set accepts decisionDocument=ticket", () => {
    expect(PreferencesSetInputSchema.parse({ key: "decisionDocument", value: "ticket" }).value).toBe("ticket");
  });

  it("preferences-set rejects decisionDocument=im", () => {
    expect(() => PreferencesSetInputSchema.parse({ key: "decisionDocument", value: "im" })).toThrow();
  });

  it("rejects a decisionDocument value for decisionChannel", () => {
    expect(() => PreferencesSetInputSchema.parse({ key: "decisionChannel", value: "spec" })).toThrow();
  });

  it("rejects always for defaultExecutionMode", () => {
    expect(() =>
      PreferencesSetInputSchema.parse({ key: "defaultExecutionMode", value: "always" }),
    ).toThrow();
  });

  it("rejects local for autoLogin", () => {
    expect(() =>
      PreferencesSetInputSchema.parse({ key: "autoLogin", value: "local" }),
    ).toThrow();
  });

  it("accepts every key the plugin ships a default for, with each value allowed for it, tasteChatUpload included", () => {
    const shippedDefaults = JSON.parse(fs.readFileSync(SHIPPED_DEFAULTS_PATH, "utf-8")) as Record<string, string>;

    expect(Object.keys(shippedDefaults)).toContain(PreferenceKey.TasteChatUpload);
    for (const [shippedKey, shippedValue] of Object.entries(shippedDefaults)) {
      expect(PreferencesSetInputSchema.parse({ key: shippedKey, value: shippedValue })).toEqual({ key: shippedKey, value: shippedValue });
      for (const allowedValue of PREFERENCE_ALLOWED_VALUES[shippedKey as PreferenceKey]) {
        expect(PreferencesSetInputSchema.parse({ key: shippedKey, value: allowedValue }).value).toBe(allowedValue);
      }
    }
  });
});

describe("watcherLifetime", () => {
  it("defaults to seven days", () => {
    expect(DEFAULT_PREFERENCES[PreferenceKey.WatcherLifetime]).toBe(PreferenceValue.SevenDays);
  });

  it("offers exactly 1d, 7d and never", () => {
    expect(PREFERENCE_ALLOWED_VALUES[PreferenceKey.WatcherLifetime]).toEqual([
      PreferenceValue.OneDay,
      PreferenceValue.SevenDays,
      PreferenceValue.Never,
    ]);
  });

  it("rejects the general always/ask values, which mean nothing for a duration", () => {
    expect(validatePreference(PreferenceKey.WatcherLifetime, PreferenceValue.Always)).toBe(false);
    expect(validatePreference(PreferenceKey.WatcherLifetime, PreferenceValue.Ask)).toBe(false);
  });

  it("maps every allowed value to seconds for the shell loop", () => {
    for (const value of PREFERENCE_ALLOWED_VALUES[PreferenceKey.WatcherLifetime]) {
      expect(WATCHER_LIFETIME_SECONDS[value], `no seconds mapping for ${value}`).toBeTypeOf("number");
    }
    expect(WATCHER_LIFETIME_SECONDS[PreferenceValue.OneDay]).toBe(86400);
    expect(WATCHER_LIFETIME_SECONDS[PreferenceValue.SevenDays]).toBe(604800);
  });

  it("maps never to 0, the guard library's unbounded sentinel", () => {
    expect(WATCHER_LIFETIME_SECONDS[PreferenceValue.Never]).toBe(0);
  });
});

describe("autoInstallCiWorkflow", () => {
  // It writes a file into the user's repository; a default is not consent to do that.
  it("defaults to ask", () => {
    expect(DEFAULT_PREFERENCES[PreferenceKey.AutoInstallCiWorkflow]).toBe(PreferenceValue.Ask);
  });

  it("accepts always, ask and never", () => {
    expect(PREFERENCE_ALLOWED_VALUES[PreferenceKey.AutoInstallCiWorkflow]).toEqual([
      PreferenceValue.Always,
      PreferenceValue.Ask,
      PreferenceValue.Never,
    ]);
  });
});

describe("tasteProfileUpload", () => {
  // It sends a summary of the user's taste off the machine; a default is not consent to do that.
  it("defaults to ask", () => {
    expect(DEFAULT_PREFERENCES[PreferenceKey.TasteProfileUpload]).toBe(PreferenceValue.Ask);
  });

  it("accepts always, ask and never", () => {
    expect(PREFERENCE_ALLOWED_VALUES[PreferenceKey.TasteProfileUpload]).toEqual([
      PreferenceValue.Always,
      PreferenceValue.Ask,
      PreferenceValue.Never,
    ]);
  });

  it("is settable through validatePreference", () => {
    expect(validatePreference("tasteProfileUpload", "never")).toBe(true);
    expect(validatePreference("tasteProfileUpload", "local")).toBe(false);
  });
});

describe("tasteChatUpload", () => {
  // It sends taste distilled from what the user types to their coding agent off the machine; a default is not consent.
  it("defaults to ask and accepts always, ask and never", () => {
    expect(DEFAULT_PREFERENCES[PreferenceKey.TasteChatUpload]).toBe(PreferenceValue.Ask);
    expect(PREFERENCE_ALLOWED_VALUES[PreferenceKey.TasteChatUpload]).toEqual([
      PreferenceValue.Always,
      PreferenceValue.Ask,
      PreferenceValue.Never,
    ]);
  });

  it("is settable through validatePreference", () => {
    expect(validatePreference("tasteChatUpload", "always")).toBe(true);
    expect(validatePreference("tasteChatUpload", "local")).toBe(false);
  });
});

describe("tasteReviewCollection", () => {
  // It reads pull requests through the user's own sign-in; a default is not consent to do that.
  it("defaults to ask and accepts always, ask and never", () => {
    expect(DEFAULT_PREFERENCES[PreferenceKey.TasteReviewCollection]).toBe(PreferenceValue.Ask);
    expect(PREFERENCE_ALLOWED_VALUES[PreferenceKey.TasteReviewCollection]).toEqual([
      PreferenceValue.Always,
      PreferenceValue.Ask,
      PreferenceValue.Never,
    ]);
  });
});

describe("tasteChatCapture", () => {
  // It reads what the user types to their coding agent; a default is not consent to do that.
  it("defaults to ask", () => {
    expect(DEFAULT_PREFERENCES[PreferenceKey.TasteChatCapture]).toBe(PreferenceValue.Ask);
  });

  it("accepts always, ask and never", () => {
    expect(PREFERENCE_ALLOWED_VALUES[PreferenceKey.TasteChatCapture]).toEqual([
      PreferenceValue.Always,
      PreferenceValue.Ask,
      PreferenceValue.Never,
    ]);
  });

  it("is settable through validatePreference", () => {
    expect(validatePreference("tasteChatCapture", "always")).toBe(true);
    expect(validatePreference("tasteChatCapture", "local")).toBe(false);
  });
});

describe("maxCatchUpRebases", () => {
  it("defaults to twenty", () => {
    expect(DEFAULT_PREFERENCES[PreferenceKey.MaxCatchUpRebases]).toBe(PreferenceValue.TwentyRebases);
  });

  it("offers exactly 10, 20, 50 and never", () => {
    expect(PREFERENCE_ALLOWED_VALUES[PreferenceKey.MaxCatchUpRebases]).toEqual([
      PreferenceValue.TenRebases,
      PreferenceValue.TwentyRebases,
      PreferenceValue.FiftyRebases,
      PreferenceValue.Never,
    ]);
  });

  it("rejects the general always/ask values, which mean nothing for a count", () => {
    expect(validatePreference(PreferenceKey.MaxCatchUpRebases, PreferenceValue.Always)).toBe(false);
    expect(validatePreference(PreferenceKey.MaxCatchUpRebases, PreferenceValue.Ask)).toBe(false);
  });

  it("maps every allowed value to a budget the tick can compare against", () => {
    for (const value of PREFERENCE_ALLOWED_VALUES[PreferenceKey.MaxCatchUpRebases]) {
      expect(CATCH_UP_REBASE_BUDGET[value], `no budget mapping for ${value}`).toBeTypeOf("number");
    }
    expect(CATCH_UP_REBASE_BUDGET[PreferenceValue.TenRebases]).toBe(10);
    expect(CATCH_UP_REBASE_BUDGET[PreferenceValue.TwentyRebases]).toBe(20);
    expect(CATCH_UP_REBASE_BUDGET[PreferenceValue.FiftyRebases]).toBe(50);
  });

  it("maps never to 0, the unbounded sentinel", () => {
    expect(CATCH_UP_REBASE_BUDGET[PreferenceValue.Never]).toBe(0);
  });

  it("parses each budget value back to the integer it names", () => {
    for (const value of PREFERENCE_ALLOWED_VALUES[PreferenceKey.MaxCatchUpRebases]) {
      if (value === PreferenceValue.Never) continue;
      expect(CATCH_UP_REBASE_BUDGET[value]).toBe(Number(value));
    }
  });
});
