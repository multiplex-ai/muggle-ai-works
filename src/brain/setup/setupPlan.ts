import { readBrainSetting } from "../setting/brainStore.js";
import { resolveRepositoryKey } from "../setting/repositoryKey.js";
import { resolveBrain } from "../setting/resolveBrain.js";
import { BrainKind } from "../setting/types.js";
import {
  EDITORS_QUESTION,
  SETUP_EXPLANATION,
  SETUP_NOTE,
  SETUP_OPTIONS,
  SETUP_QUESTION,
} from "./constants.js";
import { gatherEvidence } from "./evidence.js";
import { findFolderPublishingRisk } from "./publishing.js";
import { SetupChoice, type SetupDeps, type SetupEvidence, type SetupPlan } from "./types.js";

/** Whether the user has answered the setup question for this repository or for all, "not now" included. */
export function isBrainAnswered(deps: Pick<SetupDeps, "cwd" | "dataDir">): boolean {
  const setting = readBrainSetting(deps.dataDir);
  const repositoryKey = resolveRepositoryKey(deps.cwd);
  return setting.default !== undefined || (repositoryKey !== undefined && setting.repositories[repositoryKey] !== undefined);
}

function withPublicWarning(evidence: SetupEvidence, deps: SetupDeps): SetupEvidence {
  const warning = evidence.isForThisRepositoryOnly ? findFolderPublishingRisk(deps.cwd, deps)?.warning : undefined;
  return warning ? { ...evidence, warning: warning } : evidence;
}

/** The setup question with its evidence, the same for the terminal and an agent. */
export function buildSetupPlan(deps: SetupDeps): SetupPlan {
  const evidence = gatherEvidence(deps).map((evidence) => withPublicWarning(evidence, deps));
  const storedDefault = readBrainSetting(deps.dataDir).default;
  const hasBrain = storedDefault !== undefined && storedDefault.kind !== BrainKind.None;
  const suggestedChoice = evidence[0] && (evidence[0].brain.kind === BrainKind.Git ? SetupChoice.GitRepository : SetupChoice.Folder);
  return {
    explanation: SETUP_EXPLANATION,
    question: SETUP_QUESTION,
    options: SETUP_OPTIONS.map((option) =>
      // "Not now" must not disconnect a brain that is already in use.
      option.choice === SetupChoice.NotNow && hasBrain ? { ...option, description: "Keep the one you have.", command: undefined } : { ...option },
    ),
    note: SETUP_NOTE,
    editorsQuestion: EDITORS_QUESTION,
    evidence: evidence,
    ...(suggestedChoice ? { suggestedChoice: suggestedChoice } : {}),
    current: resolveBrain({ cwd: deps.cwd, dataDir: deps.dataDir, homeDirectory: deps.homeDirectory }),
  };
}
