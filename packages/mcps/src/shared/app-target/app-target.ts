/** Decides whether a change is to a web app, an iOS app or both, from the repository's files alone. */

import { isAbsolute, relative } from "node:path";

import { AppFinder } from "./app-finder.js";
import {
  BOTH_TARGETS_LABEL,
  EVIDENCE_LABELS,
  MAX_REASON_ENTRIES,
  NAMED_APP_BUNDLE_PATTERN,
  NAMED_URL_PATTERN,
  SUPPORTING_FILE_PATTERN,
  TARGET_LABELS,
  TARGETS_BY_NAME,
} from "./app-target-constants.js";
import {
  AppTargetEnum,
  AppTargetEvidenceKindEnum,
  AppTargetOutcomeEnum,
  type AppTargetDetection,
  type IAppTargetEvidence,
  type IAppTargetRequest,
} from "./app-target-types.js";
import { isIgnoredFolderName, RepositoryFolders } from "./repository-folders.js";

function targetsOf(evidence: IAppTargetEvidence[]): AppTargetEnum[] {
  return Object.values(AppTargetEnum).filter((target) => evidence.some((entry) => entry.targets.includes(target)));
}

function labelTargets(targets: AppTargetEnum[]): string {
  return targets.length > 1 ? BOTH_TARGETS_LABEL : TARGET_LABELS[targets[0]];
}

function describeEvidence(evidence: IAppTargetEvidence[]): string {
  const entries = evidence.slice(0, MAX_REASON_ENTRIES).map((entry) => {
    const platform = entry.targets.map((target) => (target === AppTargetEnum.Ios ? "iOS" : "web")).join(" and ");
    const isPlatformSaid = entry.targets.length === 1 && entry.targets[0] === AppTargetEnum.Web;
    const label = EVIDENCE_LABELS[entry.kind];
    return `${entry.path} (${platform === "" || isPlatformSaid ? label : `${label} for ${platform}`})`;
  });
  const hiddenCount = evidence.length - entries.length;
  return `${entries.join(", ")}${hiddenCount > 0 ? ` and ${hiddenCount} more` : ""}`;
}

function detected(evidence: IAppTargetEvidence[], describe: (found: string) => string): AppTargetDetection {
  const supporting = evidence.filter((entry) => entry.targets.length > 0);
  const targets = targetsOf(supporting);
  return {
    outcome: AppTargetOutcomeEnum.Detected,
    targets: targets,
    evidence: supporting,
    reason: `${labelTargets(targets)}: ${describe(describeEvidence(supporting))}.`,
  };
}

function ask(evidence: IAppTargetEvidence[], why: string): AppTargetDetection {
  return { outcome: AppTargetOutcomeEnum.Ask, evidence: evidence, reason: `${why} Say which one to test.` };
}

function readNamedTarget(name: string): AppTargetDetection {
  const targets =
    TARGETS_BY_NAME.get(name.toLowerCase()) ??
    (NAMED_URL_PATTERN.test(name) ? [AppTargetEnum.Web] : undefined) ??
    (NAMED_APP_BUNDLE_PATTERN.test(name) ? [AppTargetEnum.Ios] : undefined);
  if (targets === undefined) {
    return ask([], `"${name}" is not ios, web, both, a URL or an app bundle.`);
  }
  return {
    outcome: AppTargetOutcomeEnum.Detected,
    targets: [...targets],
    evidence: [{ kind: AppTargetEvidenceKindEnum.UserNamed, path: name, targets: [...targets] }],
    reason: `${labelTargets(targets)}: you named ${name}.`,
  };
}

/** Changed files inside the repository, relative with forward slashes, without dependency and build output. */
function normalizeChangedFiles(repositoryRoot: string, changedFiles: string[]): string[] {
  return changedFiles
    .map((file) => (isAbsolute(file) ? relative(repositoryRoot, file) : file))
    .map((file) => file.replace(/\\/g, "/").replace(/^(\.\/)+/, ""))
    .filter((file) => file !== "" && !isAbsolute(file) && !file.split("/").includes(".."))
    .filter((file) => !file.split("/").slice(0, -1).some(isIgnoredFolderName));
}

async function findTouchedApps(finder: AppFinder, files: string[]): Promise<IAppTargetEvidence[]> {
  const touched = new Map<string, IAppTargetEvidence>();
  for (const file of files) {
    for (const entry of await finder.findNearestApp(file)) {
      const key = `${entry.kind}:${entry.path}`;
      const known = touched.get(key);
      touched.set(key, known === undefined ? entry : { ...entry, targets: targetsOf([known, entry]) });
    }
  }
  return [...touched.values()];
}

/** The user's choice wins, then the apps nearest the changed files, then the repository as a whole. */
export async function detectAppTarget(request: IAppTargetRequest): Promise<AppTargetDetection> {
  const name = request.namedTarget?.trim() ?? "";
  if (name !== "") {
    return readNamedTarget(name);
  }

  const finder = new AppFinder(new RepositoryFolders(request.repositoryRoot));
  const files = normalizeChangedFiles(request.repositoryRoot, request.changedFiles);
  const isSupporting = (file: string): boolean => SUPPORTING_FILE_PATTERN.test(file);
  for (const group of [files.filter((file) => !isSupporting(file)), files.filter(isSupporting)]) {
    const touched = await findTouchedApps(finder, group);
    if (targetsOf(touched).length > 0) {
      return detected(touched, (found) => `the change touches ${found}`);
    }
    if (touched.length > 0) {
      return ask(touched, `The change touches only a part that is neither web nor iOS: ${describeEvidence(touched)}.`);
    }
  }

  const scan = await finder.scanRepository();
  if (targetsOf(scan.evidence).length > 0) {
    return detected(scan.evidence, (found) => `the repository has ${found}`);
  }
  if (scan.evidence.length > 0) {
    return ask(scan.evidence, `The repository has no web or iOS app, only ${describeEvidence(scan.evidence)}.`);
  }
  return ask(
    [],
    scan.isCutShort
      ? "No web or iOS app was found near the change, and the repository is too large to search in full."
      : "No web or iOS app was found near the change or in the repository.",
  );
}
