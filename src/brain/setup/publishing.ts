import { defaultSkipProbes } from "../../e2e-skip/probes.js";
import { findMainWorkingTreeRoot, readOriginUrl, repositoryKeyOfRemote, resolveRepositoryKey } from "../setting/repositoryKey.js";
import { checkPublishTarget } from "../visibility/repositoryVisibility.js";
import { RepositoryVisibility } from "../visibility/types.js";
import { canonicalPath } from "./access.js";
import { PUBLIC_REPOSITORY_WARNING, UNCHECKED_REPOSITORY_WARNING } from "./constants.js";
import type { SetupDeps } from "./types.js";

/** Whether a folder, existing or not, is in the repository containing `cwd`, in any of its working trees, links followed. */
export function isInCurrentRepository(folder: string, cwd: string): boolean {
  const mainRoot = findMainWorkingTreeRoot(canonicalPath(folder));
  return mainRoot !== undefined && mainRoot === findMainWorkingTreeRoot(cwd);
}

/** What to tell the user before keeping knowledge in a folder whose repository is public or may be; undefined when there is nothing to. */
export function warnAboutPublishing(folder: string, deps: SetupDeps): string | undefined {
  const directory = canonicalPath(folder);
  const mainRoot = findMainWorkingTreeRoot(directory);
  if (mainRoot === undefined) return undefined;
  const originUrl = readOriginUrl(directory);
  // A repository that was never connected to a host is published nowhere.
  if (!originUrl && defaultSkipProbes.runGit(["remote"], mainRoot)?.trim() === "") return undefined;
  const target = checkPublishTarget((originUrl && repositoryKeyOfRemote(originUrl)) || "", deps);
  if (!target.isTreatedAsPublic) return undefined;
  const message = target.visibility === RepositoryVisibility.Public ? PUBLIC_REPOSITORY_WARNING : UNCHECKED_REPOSITORY_WARNING;
  return message.replace("{repository}", () => resolveRepositoryKey(directory) ?? mainRoot);
}
