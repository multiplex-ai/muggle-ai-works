import { PreferenceValue } from "../../packages/mcps/src/shared/preferences-types.js";
import {
  CI_ENVIRONMENT_VARIABLE,
  CI_UNSET_VALUES,
  UNATTENDED_ENVIRONMENT_VARIABLE,
  UNATTENDED_FLAG_VALUE,
} from "./constants.js";

/**
 * Whether someone can answer a question in chat: the run is neither unattended (`MUGGLE_UNATTENDED=1`) nor in CI
 * (`CI` set), and `chatQuestions` is not `never`.
 * @param environment - The process environment, or a stand-in for it.
 * @param chatQuestions - The resolved `chatQuestions` preference, or undefined when nothing sets it.
 */
export function isChatReachable(environment: Record<string, string | undefined>, chatQuestions: string | undefined): boolean {
  if (environment[UNATTENDED_ENVIRONMENT_VARIABLE] === UNATTENDED_FLAG_VALUE) return false;
  const ciValue = environment[CI_ENVIRONMENT_VARIABLE];
  if (ciValue !== undefined && !CI_UNSET_VALUES.includes(ciValue.trim().toLowerCase())) return false;
  return chatQuestions !== PreferenceValue.Never;
}
