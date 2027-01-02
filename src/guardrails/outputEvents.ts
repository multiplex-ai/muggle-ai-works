import { PreferenceKey, PreferenceValue } from "../../packages/mcps/src/shared/preferences-types.js";
import type { GuardrailState } from "./types.js";

interface OutputEvent {
  readonly id: string;
  readonly preferences: readonly PreferenceKey[];
  readonly notice: string;
  readonly matches: (text: string, state: GuardrailState) => boolean;
}

// Model prose is evidence for a notification only. Never copy a path, command,
// URL or instruction from that prose into the agent's hook prompt.
const HAS_PR = /\b(?:opened|created|raised)\s+(?:the |a )?(?:pr|pull request)\s*#?\d+|\/pull\/\d+\b|\bpr\s*#\d+\b/i;
const CHANGE = /\b(?:changes?|fix(?:es)?|patch|implementation|commit(?:ted|s)?|branch)\b/i;
const LOCAL = /\b(?:committed locally|local commit|local only|unpublished|unpushed|not (?:yet )?(?:been )?(?:pushed|published)|haven't (?:pushed|published))\b/i;
const NO_CHANGE = /\b(?:no (?:code )?changes|nothing to commit|no (?:pr|pull request) (?:is )?(?:needed|required)|do not (?:push|publish)|at your request|as requested,? (?:I )?(?:kept|left))\b/i;
const NO_PR = /\b(?:no (?:open )?(?:pr|pull request)|(?:didn't|did not|haven't|have not|still need to) (?:open|opened|create|created|raise|raised) (?:a |the )?(?:pr|pull request)|(?:pr|pull request) (?:was |is )?(?:not (?:yet )?opened|pending))\b/i;
const TESTED = /\b(?:tests?|suite|checks?|ci|evals?)\b.{0,40}\b(?:green|passed|passing)\b/i;
const NO_E2E = /\b(?:no (?:browser |e2e |acceptance )+(?:tests?|run)|(?:skipped|did not run|didn't run|haven't run) (?:the )?(?:e2e|browser tests?)|(?:e2e|browser tests?) (?:was |were )?(?:skipped|not run|pending))\b/i;
const NO_WATCH = /\b(?:unwatched|no (?:pr )?watcher|(?:watcher|watch) (?:is |was )?(?:not (?:active|armed|started|running)|missing|inactive))\b/i;
const NO_WALKTHROUGH = /\b(?:no (?:visual )?walkthrough|walkthrough (?:is |was )?(?:missing|pending|not (?:posted|attached)))\b/i;

/** The complete catalog of agent-facing output notifications. No event performs its own remediation. */
export const OUTPUT_EVENTS: readonly OutputEvent[] = [
  {
    id: "PR_PENDING",
    preferences: [PreferenceKey.AutoRouteBuildToMuggleDo, PreferenceKey.AutoCreatePR],
    notice: "Change reported without a PR. Check Muggle Do delivery.",
    matches: (text, state) => !state.buildSkipped && !state.prsHandled.length && !HAS_PR.test(text)
      && !NO_CHANGE.test(text) && CHANGE.test(text) && (LOCAL.test(text) || NO_PR.test(text)),
  },
  {
    id: "E2E_PENDING",
    preferences: [PreferenceKey.AutoE2ETest],
    notice: "Validation reported without E2E. Check acceptance coverage.",
    matches: (text, state) => !state.e2eSkipped && !state.e2eRun && NO_E2E.test(text)
      && (!!state.unitTestsGreen || TESTED.test(text) || HAS_PR.test(text)),
  },
  {
    id: "WATCH_PENDING",
    preferences: [PreferenceKey.AutoWatchPR],
    notice: "PR reported without a watcher. Check follow-up.",
    matches: (text, state) => !state.watchSkipped && NO_WATCH.test(text)
      && (!!state.prsHandled.length || HAS_PR.test(text)),
  },
  {
    id: "WALKTHROUGH_PENDING",
    preferences: [PreferenceKey.PostPRVisualWalkthrough],
    notice: "PR walkthrough reported missing. Check the review evidence.",
    matches: (text, state) => !state.walkthroughSkipped && !state.walkthroughsVerified && !state.e2eSkipSettledOnPrs
      && NO_WALKTHROUGH.test(text) && (!!state.prsHandled.length || HAS_PR.test(text)),
  },
];

export function catchOutputEvents(
  message: string,
  state: GuardrailState,
  preference: (key: PreferenceKey) => string | undefined,
): readonly OutputEvent[] {
  const text = message
    .replace(/(?:\x60{3}|~~~)[\s\S]*?(?:\x60{3}|~~~|$)/g, " ")
    .replace(/^[ \t]*>.*$/gm, " ")
    .replace(/[*_\x60]/g, "")
    .replace(/’/g, "'")
    .replace(/\s+/g, " ");
  return OUTPUT_EVENTS.filter((event) =>
    !state.notifiedOutputEvents?.includes(event.id) && event.matches(text, state)
      && event.preferences.every((key) => preference(key) === PreferenceValue.Always),
  );
}
