/**
 * Preferences service — resolve, write, reset, validate user preferences.
 *
 * Preferences are user-level: they resolve from defaults overlaid by
 * ~/.muggle-ai/preferences.json and never from inside a project.
 * Skills consume preferences via the SessionStart hook (zero tokens).
 * MCP tools import this service directly (zero tokens).
 */

import * as fs from "node:fs";
import * as path from "node:path";

import { getDataDir } from "./data-dir.js";
import { getLogger } from "./logger.js";
import { ONBOARDING_MAX_OFFERS } from "./onboarding/onboarding-constants.js";
import { deleteTasteCaptureState, deleteTasteReviewCollectionState } from "./taste-profile/taste-capture-state-reset.js";
import {
  PreferenceKey,
  PreferenceValue,
  type IPartialPreferences,
  type IPreferences,
  type IPreferencesFile,
} from "./preferences-types.js";
import {
  ProjectPreferencesReconcileOutcome,
  type IProjectPreferencesReconcileReport,
} from "./project-preferences-reconcile-types.js";
import {
  DEFAULT_PREFERENCES,
  PREFERENCE_ALLOWED_VALUES,
  PREFERENCES_FILE_NAME,
  PREFERENCES_PROJECT_DIR_NAME,
  PREFERENCES_VERSION,
} from "./preferences-constants.js";

function getGlobalPreferencesFilePath(dataDirOverride?: string): string {
  return path.join(dataDirOverride ?? getDataDir(), PREFERENCES_FILE_NAME);
}

const OPT_IN_STATE_DELETERS: Partial<Record<PreferenceKey, (dataDirOverride?: string) => void>> = {
  [PreferenceKey.TasteChatCapture]: deleteTasteCaptureState,
  [PreferenceKey.TasteReviewCollection]: deleteTasteReviewCollectionState,
};

// The opt-in ends with the write: a tick that never saw the off period would otherwise capture it on the next opt-in.
function endOptInsTurnedOff(writtenPreferences: IPartialPreferences, dataDirOverride?: string): void {
  for (const [preferenceKey, deleteOptInState] of Object.entries(OPT_IN_STATE_DELETERS)) {
    const writtenValue = writtenPreferences[preferenceKey as PreferenceKey];
    if (writtenValue !== undefined && writtenValue !== PreferenceValue.Always) deleteOptInState(dataDirOverride);
  }
}

/**
 * Check whether the global preferences file exists.
 * @param dataDirOverride - Override data dir for testing.
 */
export function isFirstRun(dataDirOverride?: string): boolean {
  return !fs.existsSync(getGlobalPreferencesFilePath(dataDirOverride));
}

/**
 * Read a preferences file from disk.
 * Returns empty preferences on any error.
 */
function readPreferencesFile(filePath: string): IPartialPreferences {
  try {
    if (!fs.existsSync(filePath)) {
      return {};
    }
    const raw = JSON.parse(fs.readFileSync(filePath, "utf-8")) as IPreferencesFile;
    return raw.preferences ?? {};
  } catch (error) {
    getLogger().warn("Failed to read preferences file", {
      path: filePath,
      error: error instanceof Error ? error.message : String(error),
    });
    return {};
  }
}

function writePreferencesFile(filePath: string, prefs: IPartialPreferences): void {
  // Preserve sibling top-level blocks (e.g. `llmEnv`); rewriting only `version` + `preferences`
  // would silently drop them on every preference write.
  const existing = readRawPreferencesFile(filePath);
  const file: IPreferencesFile = {
    ...existing,
    ...unseededStamp(existing),
    version: PREFERENCES_VERSION,
    preferences: prefs,
  };
  fs.writeFileSync(filePath, `${JSON.stringify(file, null, 2)}\n`, "utf-8");
}

// A file holding no preference was never seeded, so whatever is saved into it is the user's own choice.
function unseededStamp(existing: Partial<IPreferencesFile>): Partial<IPreferencesFile> {
  const hasSavedPreference = Object.keys(existing.preferences ?? {}).length > 0;
  return hasSavedPreference || existing.seededDefaultsRemovedAt
    ? {}
    : { seededDefaultsRemovedAt: new Date().toISOString() };
}

// Declining until the walkthrough retires stamps it completed too, and a decline chooses nothing.
function hasAnsweredWalkthrough(existing: Partial<IPreferencesFile>): boolean {
  return Boolean(existing.onboardingCompletedAt) && (existing.onboardingOfferCount ?? 0) < ONBOARDING_MAX_OFFERS;
}

function readRawPreferencesFile(filePath: string): Partial<IPreferencesFile> {
  try {
    if (!fs.existsSync(filePath)) {
      return {};
    }
    return JSON.parse(fs.readFileSync(filePath, "utf-8")) as Partial<IPreferencesFile>;
  } catch {
    return {};
  }
}

/**
 * Resolve effective preferences: defaults overlaid by ~/.muggle-ai/preferences.json.
 * @param dataDirOverride - Override data dir for testing.
 */
export function resolvePreferences(dataDirOverride?: string): IPreferences {
  const saved = readPreferencesFile(getGlobalPreferencesFilePath(dataDirOverride));
  return { ...DEFAULT_PREFERENCES, ...saved };
}

/**
 * Write preferences to ~/.muggle-ai/preferences.json, merged over what is already there.
 * @param prefs - Partial preferences to write.
 * @param dataDirOverride - Override data dir for testing.
 */
export function writePreferences(prefs: IPartialPreferences, dataDirOverride?: string): void {
  const dir = dataDirOverride ?? getDataDir();
  fs.mkdirSync(dir, { recursive: true });

  const filePath = path.join(dir, PREFERENCES_FILE_NAME);
  const existing = readPreferencesFile(filePath);
  writePreferencesFile(filePath, { ...existing, ...prefs });
  endOptInsTurnedOff(prefs, dataDirOverride);
}

/**
 * Read the non-preference top-level blocks of the preferences file.
 *
 * Onboarding state, the telemetry disclosure stamp, and `llmEnv` are siblings of
 * `preferences`, so callers that need them read through here rather than reaching
 * for the file directly.
 *
 * @param dataDirOverride - Override data dir for testing.
 */
export function readPreferencesMetadata(dataDirOverride?: string): Partial<IPreferencesFile> {
  const metadata: Partial<IPreferencesFile> = {
    ...readRawPreferencesFile(getGlobalPreferencesFilePath(dataDirOverride)),
  };
  delete metadata.preferences;
  return metadata;
}

/**
 * Write preferences and top-level metadata in a single pass.
 *
 * Two writers share this file and neither locks it, so a caller that needs to set
 * preferences and a sibling stamp together must do it in one write — sequencing two
 * calls lets the other writer land in between and lose one of them.
 *
 * @param prefs - Partial preferences, merged over what is already saved.
 * @param metadata - Top-level fields to merge alongside `preferences`.
 * @param dataDirOverride - Override data dir for testing.
 */
export function writePreferencesWithMetadata(
  prefs: IPartialPreferences,
  metadata: Partial<IPreferencesFile>,
  dataDirOverride?: string,
): void {
  const dir = dataDirOverride ?? getDataDir();
  fs.mkdirSync(dir, { recursive: true });

  const filePath = path.join(dir, PREFERENCES_FILE_NAME);
  const existing = readRawPreferencesFile(filePath);
  const file: IPreferencesFile = {
    ...existing,
    ...unseededStamp(existing),
    ...metadata,
    version: PREFERENCES_VERSION,
    preferences: { ...(existing.preferences ?? {}), ...prefs },
  };
  fs.writeFileSync(filePath, `${JSON.stringify(file, null, 2)}
`, "utf-8");
  endOptInsTurnedOff(prefs, dataDirOverride);
}

/**
 * Replace the `llmEnv` block, or remove it, leaving every other top-level block intact.
 * @param llmEnv - The new block; undefined removes it.
 * @param dataDirOverride - Override data dir for testing.
 */
export function writeLlmEnvBlock(llmEnv: Record<string, string> | undefined, dataDirOverride?: string): void {
  const dir = dataDirOverride ?? getDataDir();
  fs.mkdirSync(dir, { recursive: true });

  const filePath = path.join(dir, PREFERENCES_FILE_NAME);
  const existing = readRawPreferencesFile(filePath);
  const file: IPreferencesFile = {
    ...existing,
    version: PREFERENCES_VERSION,
    preferences: existing.preferences ?? {},
    llmEnv: llmEnv,
  };
  if (llmEnv === undefined) {
    delete file.llmEnv;
  }
  fs.writeFileSync(filePath, `${JSON.stringify(file, null, 2)}\n`, "utf-8");
}

/**
 * Create the preferences file when it is missing, and once per file drop the shipped defaults an earlier
 * setup saved into it. Behavior that only the user's own choice may switch on reads this file, and a seeded
 * default is not one. Resolved values do not change: a dropped key falls back to the same default.
 *
 * The values of a user who answered the walkthrough are kept, as is a file that cannot be parsed.
 *
 * @param dataDirOverride - Override data dir for testing.
 * @returns The keys dropped; empty when there was nothing to drop.
 */
export function removeSeededDefaults(dataDirOverride?: string): PreferenceKey[] {
  if (isFirstRun(dataDirOverride)) {
    writePreferences({}, dataDirOverride);
    return [];
  }

  const filePath = getGlobalPreferencesFilePath(dataDirOverride);
  const existing = readRawPreferencesFile(filePath);
  const savedPreferences = existing.preferences;
  if (!savedPreferences || existing.seededDefaultsRemovedAt || hasAnsweredWalkthrough(existing)) return [];

  const seededKeys = (Object.keys(savedPreferences) as PreferenceKey[]).filter(
    (key) => savedPreferences[key] === DEFAULT_PREFERENCES[key],
  );
  const chosenPreferences = Object.fromEntries(
    Object.entries(savedPreferences).filter(([key]) => !seededKeys.includes(key as PreferenceKey)),
  ) as IPartialPreferences;
  const file: IPreferencesFile = {
    ...existing,
    version: PREFERENCES_VERSION,
    seededDefaultsRemovedAt: new Date().toISOString(),
    preferences: chosenPreferences,
  };
  fs.writeFileSync(filePath, `${JSON.stringify(file, null, 2)}\n`, "utf-8");
  return seededKeys;
}

/**
 * Reset a preference key (or the entire file) back to defaults.
 * @param key - Key to reset, or undefined to reset the entire file.
 * @param dataDirOverride - Override data dir for testing.
 */
export function resetPreference(key: string | undefined, dataDirOverride?: string): void {
  const filePath = getGlobalPreferencesFilePath(dataDirOverride);

  if (!fs.existsSync(filePath)) {
    return;
  }

  // No opt-in defaults to `always`, so dropping the saved value turns it off too.
  for (const [preferenceKey, deleteOptInState] of Object.entries(OPT_IN_STATE_DELETERS)) {
    if (!key || key === preferenceKey) deleteOptInState(dataDirOverride);
  }

  if (!key) {
    writePreferencesFile(filePath, {});
    return;
  }

  const existing = readPreferencesFile(filePath);
  delete existing[key as PreferenceKey];
  writePreferencesFile(filePath, existing);
}

/**
 * Reconcile a legacy `<cwd>/.muggle-ai/preferences.json` against global preferences.
 *
 * Copies the project file forward only when no global file exists yet. Merging it
 * into an existing global file would silently apply choices the user made for one
 * project to every other project, so those keys are reported back as shadowed
 * instead. The project file itself is never modified or deleted.
 *
 * @param cwd - Project root to inspect.
 * @param dataDirOverride - Override data dir for testing.
 */
export function reconcileProjectPreferences(
  cwd: string,
  dataDirOverride?: string,
): IProjectPreferencesReconcileReport {
  const projectFilePath = path.join(cwd, PREFERENCES_PROJECT_DIR_NAME, PREFERENCES_FILE_NAME);
  const projectPreferences = readPreferencesFile(projectFilePath);
  const projectKeys = Object.keys(projectPreferences) as PreferenceKey[];

  if (projectKeys.length === 0) {
    return {
      outcome: ProjectPreferencesReconcileOutcome.NoAction,
      projectFilePath: projectFilePath,
      shadowedKeys: [],
    };
  }

  if (isFirstRun(dataDirOverride)) {
    writePreferences(projectPreferences, dataDirOverride);
    return {
      outcome: ProjectPreferencesReconcileOutcome.CopiedToGlobal,
      projectFilePath: projectFilePath,
      shadowedKeys: [],
    };
  }

  const resolved = resolvePreferences(dataDirOverride);
  const shadowedKeys = projectKeys.filter((key) => projectPreferences[key] !== resolved[key]);

  return {
    outcome:
      shadowedKeys.length > 0
        ? ProjectPreferencesReconcileOutcome.KeysShadowed
        : ProjectPreferencesReconcileOutcome.NoAction,
    projectFilePath: projectFilePath,
    shadowedKeys: shadowedKeys,
  };
}

/**
 * Validate that a key and value are valid preferences. Per-key validation:
 * each key has its own set of allowed values (see PREFERENCE_ALLOWED_VALUES).
 */
export function validatePreference(key: string, value: string): boolean {
  const validKeys = Object.values(PreferenceKey) as string[];
  if (!validKeys.includes(key)) {
    return false;
  }
  const allowed = PREFERENCE_ALLOWED_VALUES[key as PreferenceKey] as readonly string[];
  return allowed.includes(value);
}

/**
 * Format resolved preferences as a compact one-liner for session context.
 */
export function formatPreferencesOneLiner(prefs: IPreferences): string {
  return Object.entries(prefs)
    .map(([key, value]) => `${key}=${value}`)
    .join(" ");
}
