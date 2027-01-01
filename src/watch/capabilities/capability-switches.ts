import { PreferenceValue, type IPreferences } from "../../../packages/mcps/src/shared/preferences-types.js";
import { CAPABILITY_LABELS, CAPABILITY_PREFERENCE_KEYS } from "./constants.js";
import { WatchCapability, type CapabilitySwitches, type CapabilityState } from "./types.js";

/**
 * Each capability's switch as the saved preferences set it. Only `always` is
 * on: a tick has no one to ask, and an unanswered `ask` is not consent to
 * restart sessions or arm watches.
 *
 * Output shape: `[{ capability: "alignTitles", preferenceKey: "watchAlignTitles", preferenceValue: "ask", isOn: false, label: "Align claude.ai titles" }]`
 */
export function resolveCapabilityStates(preferences: IPreferences): CapabilityState[] {
  return Object.values(WatchCapability).map((capability) => {
    const preferenceKey = CAPABILITY_PREFERENCE_KEYS[capability];
    const preferenceValue = preferences[preferenceKey];
    return {
      capability: capability,
      preferenceKey: preferenceKey,
      preferenceValue: preferenceValue,
      isOn: preferenceValue === PreferenceValue.Always,
      label: CAPABILITY_LABELS[capability],
    };
  });
}

/** The switches a tick runs with, from the capability states. */
export function capabilitySwitchesOf(states: CapabilityState[]): CapabilitySwitches {
  const switches = Object.fromEntries(Object.values(WatchCapability).map((capability) => [capability, false])) as CapabilitySwitches;
  for (const state of states) switches[state.capability] = state.isOn;
  return switches;
}

/** The capability a preference key switches, or undefined for any other key. */
export function capabilityOfPreferenceKey(preferenceKey: string): WatchCapability | undefined {
  return Object.values(WatchCapability).find((capability) => CAPABILITY_PREFERENCE_KEYS[capability] === preferenceKey);
}
