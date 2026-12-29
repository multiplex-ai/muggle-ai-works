import { homedir } from "os";
import { judgeSkipDeclaration } from "../e2e-skip/parseSkipDeclaration.js";
import { defaultSkipProbes } from "../e2e-skip/probes.js";
import { resolveSkipDeclaration } from "../e2e-skip/resolveSkip.js";
import { SkipRejection, type SkipJudgment, type SkipProbes } from "../e2e-skip/types.js";
import { resolveUserPreferenceValue } from "../pr-watch/watchPreferences.js";
import { isChangeAnsweredBySession } from "./answeredChange.js";
import { resolveTreeChange } from "./changeIdentity.js";
import { AUTO_E2E_TEST_PREFERENCE_KEY } from "./constants.js";
import { directoryAtStep, isDirectoryMove, isExistingDirectory } from "./directoryMove.js";
import { splitShellSteps } from "./shellCommands.js";
import type { DirectoryProbe, GuardrailState, HookInput } from "./types.js";

/**
 * Judge a tool call as an E2E skip declaration, holding any cited code to its
 * precondition.
 *
 * A declaration behind folder moves is judged in the checkout they lead to, and only when the session answers for the
 * change there: a session free to name any checkout could be excused in whichever one has no web surface. One that
 * never moved is judged in the session's folder. A refusal is final and never retried against the session's folder.
 *
 * `null` when the call was not a declaration; a rejected judgment when one was
 * attempted and did not qualify. The two differ for the caller: only the second
 * owes the session an explanation, and neither records a skip.
 */
export function judgeE2eSkip(
  input: HookInput,
  state: GuardrailState,
  probes: SkipProbes = defaultSkipProbes,
  isDirectory: DirectoryProbe = isExistingDirectory,
): SkipJudgment | null {
  const command = input.tool_input?.command ?? "";
  const steps = splitShellSteps(command);
  const declarationIndex = steps.findIndex((step) => !isDirectoryMove(step));
  if (declarationIndex <= 0) return judgeInCheckout(command, input.cwd, input, state, probes);

  const declarationText = command.slice(steps[declarationIndex].startIndex);
  const declared = judgeSkipDeclaration(declarationText);
  if (!declared?.accepted) return declared;
  const checkout = directoryAtStep(steps, declarationIndex, input.cwd, isDirectory);
  const change = resolveTreeChange(checkout, probes);
  if (!change) {
    return { accepted: false, rejection: SkipRejection.UnreadableCheckout, claimedCode: declared.skip.code };
  }
  if (!isChangeAnsweredBySession(state, change, probes)) {
    return {
      accepted: false,
      rejection: SkipRejection.UnansweredCheckout,
      claimedCode: declared.skip.code,
      failure: `${change.repo} on branch ${change.branch}`,
    };
  }
  const judged = judgeInCheckout(declarationText, checkout, input, state, probes);
  return judged?.accepted ? { ...judged, checkout: checkout } : judged;
}

function judgeInCheckout(
  declarationText: string,
  checkout: string | undefined,
  input: HookInput,
  state: GuardrailState,
  probes: SkipProbes,
): SkipJudgment | null {
  const homeDir = homedir();
  return resolveSkipDeclaration(declarationText, {
    cwd: checkout,
    prsHandled: state.prsHandled,
    transcriptPath: input.transcript_path,
    homeDir: homeDir,
    probe: probes,
    userAutoE2ETest: resolveUserPreferenceValue(AUTO_E2E_TEST_PREFERENCE_KEY, homeDir),
  });
}
