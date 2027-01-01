import { existsSync, readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { boundedChildTimeoutMs } from "../../hook-budget/childProcessBudget.js";
import { GIT_LOCAL_TIMEOUT_MS } from "../documents/constants.js";
import { CHANGE_REPO_REMOTE } from "../../guardrails/constants.js";
import { defaultGitRunner } from "../documents/gitRunner.js";
import { createQuoteFinder } from "../documents/quotes.js";
import { readBrainSetting } from "../setting/brainStore.js";
import { BRAIN_SETTING_FILE_NAME } from "../setting/constants.js";
import { findWorkingTreeRoot, repositoryKeyOfRemote, resolveRepositoryKey } from "../setting/repositoryKey.js";
import { resolveBrain } from "../setting/resolveBrain.js";
import { BrainKind, type BrainConnection } from "../setting/types.js";
import { checkPublishTarget, createDefaultVisibilityDeps, mustProtectBrain } from "../visibility/repositoryVisibility.js";
import { RepositoryVisibility } from "../visibility/types.js";
import { createMentionFinder } from "./brainMentions.js";
import { MAX_FINDINGS_PER_TEXT } from "./constants.js";
import {
  LeakKind,
  LeakOutcome,
  TextKind,
  type BrainScan,
  type LeakCheck,
  type LeakDeps,
  type LeakFinding,
  type LeakRequest,
  type LeakTarget,
  type RefusedTarget,
} from "./types.js";

/** The real machine's edges. */
export function createDefaultLeakDeps(): LeakDeps {
  return { ...createDefaultVisibilityDeps(), runGit: defaultGitRunner, homeDirectory: homedir() };
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

// The lookup reads a damaged file as no choice made, which here would pass everything.
function assertSettingReadable(dataDir: string): void {
  const filePath = join(dataDir, BRAIN_SETTING_FILE_NAME);
  if (!existsSync(filePath)) return;
  let store: unknown;
  try {
    store = JSON.parse(readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    store = undefined;
  }
  if (store === null || typeof store !== "object" || Array.isArray(store)) {
    throw new Error(`${filePath} cannot be read, so the connected brain is unknown. Connect it again with \`muggle brain connect\`.`);
  }
}

/** Every brain this machine is connected to, since a session may carry wording from one repository's work to another's. */
function listConnectedBrains(request: LeakRequest, deps: LeakDeps): BrainConnection[] {
  assertSettingReadable(deps.dataDir);
  const resolution = resolveBrain({
    cwd: request.cwd,
    dataDir: deps.dataDir,
    homeDirectory: deps.homeDirectory,
    ...(request.namedPlace === undefined ? {} : { namedPlace: request.namedPlace }),
  });
  const setting = readBrainSetting(deps.dataDir);
  const choices = [setting.default, ...Object.values(setting.repositories)];
  const brains = choices.filter((choice): choice is BrainConnection => choice !== undefined && choice.kind !== BrainKind.None);
  if ("brain" in resolution) brains.unshift(resolution.brain);
  // By name too: one place can be known under two.
  return [...new Map(brains.map((brain) => [`${brain.kind}\n${brain.location}\n${brain.name}`, brain])).values()];
}

function scan(brain: BrainConnection, request: LeakRequest, deps: LeakDeps): BrainScan {
  const findings: LeakFinding[] = [];
  const unread = request.unreadReason === undefined ? {} : { failure: request.unreadReason };
  const findMentions = createMentionFinder(brain, deps.homeDirectory);
  for (const { label, text } of request.texts) {
    findings.push(...findMentions(text).map((mention) => ({ ...mention, label: label })));
  }
  try {
    const findQuotes = createQuoteFinder({
      location: brain.location,
      dataDir: deps.dataDir,
      ...(request.exemptText === undefined ? {} : { exemptText: request.exemptText }),
    });
    for (const { label, text, kind } of request.texts) {
      if (kind !== TextKind.Prose) continue;
      const passages = findQuotes(text).slice(0, MAX_FINDINGS_PER_TEXT);
      findings.push(...passages.map((passage) => ({ kind: LeakKind.Quote, label: label, matched: passage })));
    }
  } catch (error) {
    return { brain: brain, findings: findings, failure: messageOf(error) };
  }
  return { brain: brain, findings: findings, ...unread };
}

/** The repository whose visibility is the brain's own; undefined for a folder no repository publishes. */
function findBrainRepository(brain: BrainConnection, deps: LeakDeps): string | undefined {
  if (brain.kind === BrainKind.Git) return repositoryKeyOfRemote(brain.location);
  const root = findWorkingTreeRoot(brain.location);
  if (root === undefined) return undefined;
  const timeoutMs = boundedChildTimeoutMs(GIT_LOCAL_TIMEOUT_MS);
  if (timeoutMs === null) return undefined;
  const listFiles = (...command: string[]): string[] | undefined => {
    const listed = deps.runGit([...command, "-z", "--", "."], { cwd: brain.location, timeoutMs: timeoutMs });
    return listed?.exitCode === 0 ? listed.stdout.toString("utf8").split("\0").filter(Boolean) : undefined;
  };
  const tracked = listFiles("ls-files");
  // Ignored files are listed too: a folder the repository holds only part of is not published.
  const unstaged = listFiles("ls-files", "--others", "--modified");
  const staged = listFiles("diff", "--cached", "--name-only", "--relative", "HEAD");
  if (!tracked?.length || !unstaged || !staged) return undefined;
  const isVisible = (path: string): boolean => !path.split("/").some((segment) => segment.startsWith("."));
  return [...unstaged, ...staged].some(isVisible) ? undefined : resolveRepositoryKey(root);
}

/** Whether anyone can read the brain already: its repository is public, and has every commit that touches the folder. */
function isPublished(brain: BrainConnection, brainRepository: string, deps: LeakDeps): boolean {
  if (mustProtectBrain(brainRepository, deps)) return false;
  if (brain.kind === BrainKind.Git) return true;
  const timeoutMs = boundedChildTimeoutMs(GIT_LOCAL_TIMEOUT_MS);
  if (timeoutMs === null) return false;
  const unpushed = deps.runGit(["rev-list", "--max-count=1", "HEAD", "--not", `--remotes=${CHANGE_REPO_REMOTE}`, "--", "."], { cwd: brain.location, timeoutMs: timeoutMs });
  return unpushed?.exitCode === 0 && unpushed.stdout.length === 0;
}

/** The first target that may not learn of the brain; undefined when all may. */
function findRefusedTarget(targets: LeakTarget[], deps: LeakDeps, brainRepository?: string): RefusedTarget | undefined {
  // No target at all is one that could not be read.
  for (const { repositoryKey } of targets.length > 0 ? targets : [{}] as LeakTarget[]) {
    if (repositoryKey === undefined) return { visibility: RepositoryVisibility.Unknown };
    if (repositoryKey.toLowerCase() === brainRepository?.toLowerCase()) continue;
    const { isTreatedAsPublic, visibility } = checkPublishTarget(repositoryKey, deps);
    if (isTreatedAsPublic) return { repositoryKey: repositoryKey, visibility: visibility };
  }
  return undefined;
}

/**
 * Whether texts may be published without giving a connected brain away. Texts that match nothing need no network.
 * It never throws: whatever keeps it from finishing is {@link LeakOutcome.Unchecked}, which refuses.
 */
export function checkLeak(request: LeakRequest, deps: LeakDeps = createDefaultLeakDeps()): LeakCheck {
  try {
    let unfinished: LeakCheck | undefined;
    for (const { brain, findings, failure } of listConnectedBrains(request, deps).map((connected) => scan(connected, request, deps))) {
      if (findings.length === 0 && failure === undefined) continue;
      const brainRepository = findBrainRepository(brain, deps);
      // The target first: when it is private that one lookup settles it, and a hook has time for little more.
      const target = findRefusedTarget(request.targets, deps, brainRepository);
      if (!target) continue;
      if (brainRepository !== undefined && isPublished(brain, brainRepository, deps)) continue;
      if (findings.length > 0) return { outcome: LeakOutcome.Refused, findings: findings, target: target };
      unfinished = { outcome: LeakOutcome.Unchecked, reason: failure ?? "" };
    }
    return unfinished ?? { outcome: LeakOutcome.Clear };
  } catch (error) {
    return { outcome: LeakOutcome.Unchecked, reason: messageOf(error) };
  }
}
