/** Writing `tasteChatCapture` as anything but `always` deletes the capture state, so a later opt-in starts anew. */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { completeOnboarding } from "../shared/onboarding/onboarding-service.js";
import { resetPreference, writePreferences, writePreferencesWithMetadata } from "../shared/preferences-service.js";
import { PreferenceKey, PreferenceValue } from "../shared/preferences-types.js";
import { getTasteCaptureStatePath } from "../shared/taste-profile/taste-paths.js";

let dataDir: string;

function seedCaptureState(): void {
  const statePath = getTasteCaptureStatePath(dataDir);
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, '{"captureSince":"2026-11-01T00:00:00.000Z"}');
}

function hasCaptureState(): boolean {
  return fs.existsSync(getTasteCaptureStatePath(dataDir));
}

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "capture-reset-"));
  writePreferences({ [PreferenceKey.TasteChatCapture]: PreferenceValue.Always }, dataDir);
  seedCaptureState();
});

afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("capture state and the preference writer", () => {
  it("keeps the state at taste/capture/state.json under the Muggle home directory", () => {
    expect(getTasteCaptureStatePath(dataDir)).toBe(path.join(dataDir, "taste", "capture", "state.json"));
  });

  it.each([PreferenceValue.Ask, PreferenceValue.Never])("deletes the state when %s is written", (value) => {
    writePreferences({ [PreferenceKey.TasteChatCapture]: value }, dataDir);

    expect(hasCaptureState()).toBe(false);
  });

  it("deletes the state when onboarding applies another value", () => {
    completeOnboarding({ [PreferenceKey.TasteChatCapture]: PreferenceValue.Never }, dataDir);

    expect(hasCaptureState()).toBe(false);
  });

  it("deletes the state when a write with metadata turns capture off", () => {
    writePreferencesWithMetadata({ [PreferenceKey.TasteChatCapture]: PreferenceValue.Ask }, {}, dataDir);

    expect(hasCaptureState()).toBe(false);
  });

  it.each([PreferenceKey.TasteChatCapture, undefined])("deletes the state when a reset of %s drops the opt-in", (key) => {
    resetPreference(key, dataDir);

    expect(hasCaptureState()).toBe(false);
  });

  it("keeps the state when always is written again or another preference changes", () => {
    writePreferences({ [PreferenceKey.TasteChatCapture]: PreferenceValue.Always }, dataDir);
    writePreferences({ [PreferenceKey.AutoLogin]: PreferenceValue.Never }, dataDir);
    writePreferencesWithMetadata({}, { onboardingOfferCount: 1 }, dataDir);
    resetPreference(PreferenceKey.AutoLogin, dataDir);

    expect(hasCaptureState()).toBe(true);
  });
});
