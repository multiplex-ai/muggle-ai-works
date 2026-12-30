import { isSameChange, repoKeyOfPrUrl, resolveTreeChange } from "../changeIdentity.js";
import { isPrDelegated } from "../delegatedE2e.js";
import { isMuggleUseMarked } from "../sessionState.js";
import { splitShellCommands } from "../shellCommands.js";
import type { ChangeIdentity, GuardrailState, HookInput } from "../types.js";
import { resolveCommandDirectory } from "./commandDirectory.js";
import {
  COMMENT_EDIT_REPO,
  MUGGLE_AGENT_TYPE,
  PR_NUMBER_OPERAND,
  PR_PUBLISH_ACTIONS,
  PR_URL_PARTS,
  REPO_FLAG,
} from "./constants.js";
import { isCarriedByCycle, listTrackedPrs } from "./cycleSlots.js";
import type { NamedPr, WorkSite } from "./types.js";

/** Whether one of Muggle's own agents made this call; its work is Muggle's whatever the user has typed since. */
export function isMuggleAgentCall(input: HookInput): boolean {
  return MUGGLE_AGENT_TYPE.test(input.agent_type ?? "");
}

/**
 * Whether this event happens during Muggle use: the session invoked a Muggle skill since the user's last prompt, or
 * one of Muggle's agents made the call. An active slot or watch does not count, since it can outlive the work by days.
 */
export function isMuggleUse(input: HookInput): boolean {
  return isMuggleAgentCall(input) || isMuggleUseMarked(input.session_id ?? "unknown");
}

function resolveWorkSite(input: HookInput): WorkSite {
  const directory = resolveCommandDirectory(input.tool_input?.command ?? "", input.cwd);
  return { directory: directory, change: resolveTreeChange(directory) };
}

/** Whether the work a shell call did is Muggle's: begun during Muggle use, or on a change a Muggle cycle carries. */
export function isMuggleShellWork(input: HookInput): boolean {
  return isMuggleUse(input) || isCarriedByCycle(resolveWorkSite(input));
}

/** Whether a muggle-do slot tracks a PR, as a watch on it does. */
export function isPrTracked(prUrl: string): boolean {
  return listTrackedPrs().some((trackedPr) => trackedPr.prUrl === prUrl);
}

/** Whether a PR is Muggle's: recorded so when it was opened or watched, or tracked by a slot since. */
export function isMugglePr(state: GuardrailState, prUrl: string): boolean {
  return (state.mugglePrs ?? []).includes(prUrl) || isPrTracked(prUrl);
}

/** Whether a PR just opened is Muggle's, from the call that opened it and the change it was opened for. */
export function isMugglePrOpen(
  input: HookInput,
  state: GuardrailState,
  prUrl: string,
  prChange: ChangeIdentity | undefined,
): boolean {
  if (isMuggleUse(input) || isPrTracked(prUrl)) return true;
  const site = resolveWorkSite(input);
  const isSiteInPrRepo = site.change?.repo === repoKeyOfPrUrl(prUrl);
  const openedChange = prChange ?? (isSiteInPrRepo ? site.change : undefined);
  return (
    isPrDelegated(prUrl, openedChange, state, Date.now()) ||
    isCarriedByCycle({ directory: site.directory, change: openedChange })
  );
}

function isPrInRepo(prUrl: string, repoPath: string): boolean {
  return repoKeyOfPrUrl(prUrl)?.endsWith(`/${repoPath.toLowerCase()}`) === true;
}

// A bare number names a PR of the repo the command ran in. With that repo unknown only the session's own record may
// answer, since slots on every repo share the low numbers.
function isNamedPrMuggles(input: HookInput, state: GuardrailState, namedPr: NamedPr): boolean {
  const siteRepo = namedPr.repoPath === undefined ? resolveWorkSite(input).change?.repo : undefined;
  const repoPath = namedPr.repoPath ?? siteRepo?.slice(siteRepo.indexOf("/") + 1);
  const isNamed = (prUrl: string): boolean =>
    prUrl.endsWith(`/${namedPr.prNumber}`) && (repoPath === undefined || isPrInRepo(prUrl, repoPath));
  if ((state.mugglePrs ?? []).some(isNamed)) return true;
  return repoPath !== undefined && listTrackedPrs().some((trackedPr) => isNamed(trackedPr.prUrl));
}

/** Whether the PR a merge or close ended is Muggle's, or it was ended during Muggle use. */
export function isMugglePrEnd(input: HookInput, state: GuardrailState, endedPr: NamedPr): boolean {
  if (isMuggleUse(input)) return true;
  const command = input.tool_input?.command ?? "";
  const repoPath = endedPr.repoPath ?? PR_URL_PARTS.exec(command)?.[1] ?? REPO_FLAG.exec(command)?.[1];
  return isNamedPrMuggles(input, state, { prNumber: endedPr.prNumber, repoPath: repoPath });
}

// The operand is the first number or PR URL that is no flag's value, so a number inside `--body` never stands in.
function readPublishedPr(command: string): NamedPr | undefined {
  for (const words of splitShellCommands(command)) {
    const actionAt = words.findIndex((word, index) => PR_PUBLISH_ACTIONS.includes(word) && words[index - 1] === "pr");
    if (actionAt < 0) continue;
    const operand = words.find(
      (word, index) =>
        index > actionAt && !words[index - 1].startsWith("-") && (PR_NUMBER_OPERAND.test(word) || PR_URL_PARTS.test(word)),
    );
    if (operand === undefined) continue;
    const urlParts = PR_URL_PARTS.exec(operand);
    if (urlParts) return { prNumber: Number(urlParts[2]), repoPath: urlParts[1] };
    return { prNumber: Number(operand.replace("#", "")), repoPath: REPO_FLAG.exec(command)?.[1] };
  }
  return undefined;
}

/**
 * Whether a command publishing PR prose does so during Muggle use or on a PR Muggle owns.
 *
 * An edit through the REST API names a comment and no PR, so there any PR the session owns in that repo counts.
 */
export function isMugglePrPublish(input: HookInput, state: GuardrailState): boolean {
  if (isMuggleUse(input)) return true;
  const command = input.tool_input?.command ?? "";
  const editedRepo = COMMENT_EDIT_REPO.exec(command)?.[1];
  if (editedRepo !== undefined) {
    const watchedPrUrls = listTrackedPrs()
      .filter((trackedPr) => trackedPr.ownerSessionId === state.sessionId)
      .map((trackedPr) => trackedPr.prUrl);
    return [...(state.mugglePrs ?? []), ...watchedPrUrls].some((prUrl) => isPrInRepo(prUrl, editedRepo));
  }
  const publishedPr = readPublishedPr(command);
  if (publishedPr) return isNamedPrMuggles(input, state, publishedPr);
  const site = resolveWorkSite(input);
  const isOnMugglePr = (state.mugglePrs ?? []).some((prUrl) => isSameChange(state.prChanges?.[prUrl], site.change));
  return isOnMugglePr || isCarriedByCycle(site);
}
