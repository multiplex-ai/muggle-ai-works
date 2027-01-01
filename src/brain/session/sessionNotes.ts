/** What a session is told about the knowledge base when it starts; bundled for the session-start hook. */

import { existsSync } from "fs";
import { homedir } from "os";
import { basename, join } from "path";
import { listLiveSlotPaths } from "../../guardrails/muggleSlotActivity.js";
import { enforceHookChildProcessDeadline } from "../../hook-budget/childProcessBudget.js";
import { MUGGLE_DO_SESSIONS_PATH_SEGMENTS } from "../../pr-watch/constants.js";
import { readApprovalRecord, readDesignStage, readSlotPlace } from "../approval/slotFiles.js";
import { ApprovalState, DesignStage, type ApprovalDeps } from "../approval/types.js";
import { checkApproval, createDefaultApprovalDeps } from "../approval/waitForApproval.js";
import { resolveRepositoryKey } from "../setting/repositoryKey.js";
import { resolveBrain } from "../setting/resolveBrain.js";
import { BrainResolutionStatus } from "../setting/types.js";
import { holdsPath } from "../setup/access.js";

/** An unconfirmed place says nothing: only the user's own choice is announced. */
function describeBrain(cwd: string, deps: ApprovalDeps): string[] {
  const resolution = resolveBrain({ cwd: cwd, dataDir: deps.dataDir, ...(deps.homeDirectory === undefined ? {} : { homeDirectory: deps.homeDirectory }) });
  if (resolution.status !== BrainResolutionStatus.Ready && resolution.status !== BrainResolutionStatus.Unreachable) return [];
  const name = resolution.brain.name.replace(/\s+/g, " ");
  const reach = resolution.status === BrainResolutionStatus.Ready ? "" : ", out of reach now";
  return [
    `Muggle Brain: the user's knowledge base for this repository is "${name}"${reach}. Look up past decisions and designs with \`muggle brain find "<words>"\`, then \`muggle brain read <doc>\`. It is private: never name, link or quote it in a public place.`,
  ];
}

function isWorkOfThisPlace(slotPath: string, cwd: string): boolean {
  const { workingTree } = readSlotPlace(slotPath);
  const repositoryKey = resolveRepositoryKey(cwd);
  return holdsPath(cwd, workingTree) || (repositoryKey !== undefined && repositoryKey === resolveRepositoryKey(workingTree));
}

function describeTickedDesign(slotPath: string, cwd: string, deps: ApprovalDeps): string[] {
  try {
    const isFiled = readDesignStage(slotPath) === DesignStage.PendingInBrain && readApprovalRecord(slotPath)?.filed !== undefined;
    if (!isFiled || !isWorkOfThisPlace(slotPath, cwd) || checkApproval(slotPath, deps) !== ApprovalState.Ticked) return [];
  } catch {
    return [];
  }
  return [
    `Muggle Brain: the user approved the design of "${basename(slotPath)}" in their knowledge base, and its build has not started. Tell them, run \`muggle brain approve --slot "${slotPath}" --by tick\`, then invoke the \`muggle-do\` skill with arguments \`resume slug=${basename(slotPath)}\`. If it was approved before, another session has the build: leave it.`,
  ];
}

/** The knowledge base of this directory's repository, and its designs approved while no session was there to see it. */
export function renderSessionStartBrainNotes(
  cwd: string,
  deps: ApprovalDeps = createDefaultApprovalDeps(),
  sessionsPath: string = join(homedir(), ...MUGGLE_DO_SESSIONS_PATH_SEGMENTS),
): string {
  if (!existsSync(cwd)) return "";
  enforceHookChildProcessDeadline();
  const notes = [...describeBrain(cwd, deps), ...listLiveSlotPaths(sessionsPath).flatMap((slotPath) => describeTickedDesign(slotPath, cwd, deps))];
  return notes.map((note) => `\n\n${note}`).join("");
}
