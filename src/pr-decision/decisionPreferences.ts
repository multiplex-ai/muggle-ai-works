import { DEFAULT_PREFERENCES, PREFERENCE_ALLOWED_VALUES } from "../../packages/mcps/src/shared/preferences-constants.js";
import type { PreferenceKey, PreferenceValue } from "../../packages/mcps/src/shared/preferences-types.js";

/**
 * The owner's `decisionChannel` or `decisionDocument`. An unset or invalid value reads as the shipped default, so a
 * hand-edited preferences file cannot strand a decision.
 * @param readPreference - One preference as the user's file over the shipped defaults sets it.
 */
export function resolveChannelPreference(
  readPreference: (preferenceKey: PreferenceKey) => string | undefined,
  preferenceKey: PreferenceKey.DecisionChannel | PreferenceKey.DecisionDocument,
): PreferenceValue {
  const configuredValue = readPreference(preferenceKey);
  return PREFERENCE_ALLOWED_VALUES[preferenceKey].find((allowedValue) => allowedValue === configuredValue) ?? DEFAULT_PREFERENCES[preferenceKey];
}
