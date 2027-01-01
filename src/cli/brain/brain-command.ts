/** `muggle brain`: output and exit codes only. The rules live in `src/brain`. */

import { readFileSync } from "fs";
import { homedir } from "os";
import { join, resolve } from "path";
import { approveDesign, rejectDesign } from "../../brain/approval/decideDesign.js";
import { showDesign } from "../../brain/approval/showDesign.js";
import { submitDesign } from "../../brain/approval/submitDesign.js";
import { ApprovalMethod, WaitOutcome } from "../../brain/approval/types.js";
import { createDefaultWaitDeps, waitForApproval } from "../../brain/approval/waitForApproval.js";
import { proposeDecision, proposeImplemented } from "../../brain/decisions/propose.js";
import { listProposals, recordApproved, recordSlot } from "../../brain/decisions/record.js";
import { ProposalKind, ProposalStage, type RecordResult } from "../../brain/decisions/types.js";
import { openBrain } from "../../brain/documents/openBrain.js";
import { findDocuments, readDocument } from "../../brain/documents/readDocuments.js";
import type { OpenBrain } from "../../brain/documents/types.js";
import { checkLeak } from "../../brain/leak/checkLeak.js";
import { describeLeakCheck } from "../../brain/leak/describeLeak.js";
import { readRecordedPlace, readRequestWording } from "../../brain/leak/exemptText.js";
import { readPushContents } from "../../brain/leak/pushContents.js";
import { TextKind, type LeakTarget, type PushContents } from "../../brain/leak/types.js";
import { formatBrainMap } from "../../brain/map/brainMap.js";
import { resolveRepositoryKey } from "../../brain/setting/repositoryKey.js";
import { resolveBrain } from "../../brain/setting/resolveBrain.js";
import { BrainResolutionStatus, type BrainResolution } from "../../brain/setting/types.js";
import { connectBrain } from "../../brain/setup/connectBrain.js";
import { toConnectRequest } from "../../brain/setup/connectOptions.js";
import { createDefaultSetupDeps } from "../../brain/setup/setupDeps.js";
import { buildSetupPlan } from "../../brain/setup/setupPlan.js";
import { ConnectOutcome, type ConnectResult } from "../../brain/setup/types.js";
import { GITHUB_HOST } from "../../brain/visibility/constants.js";
import { checkPublishTarget } from "../../brain/visibility/repositoryVisibility.js";
import { RepositoryVisibility } from "../../brain/visibility/types.js";
import { MUGGLE_DO_SESSIONS_PATH_SEGMENTS } from "../../pr-watch/constants.js";
import { resolveSlotPath } from "../../pr-decision/decisionFlags.js";
import {
  BrainExitCode,
  type BrainApproveFlags,
  type BrainCheckFlags,
  type BrainCommandDeps,
  type BrainCommandRun,
  type BrainConnectFlags,
  type BrainProposeFlags,
  type BrainRecordFlags,
  type BrainResolveFlags,
  type BrainSetupFlags,
  type BrainShowFlags,
  type BrainSlotFlags,
} from "./brain-command-types.js";
import { printConnected, runBrainStep } from "./brain-terminal-step.js";

const WAIT_EXIT_CODES: Readonly<Record<WaitOutcome, BrainExitCode>> = {
  [WaitOutcome.Ticked]: BrainExitCode.Success,
  [WaitOutcome.BrainBack]: BrainExitCode.BrainBack,
  [WaitOutcome.Expired]: BrainExitCode.Expired,
  [WaitOutcome.Settled]: BrainExitCode.Settled,
};

const WAIT_MESSAGES: Readonly<Record<WaitOutcome, string>> = {
  [WaitOutcome.Ticked]: "The customer ticked the approval box.",
  [WaitOutcome.BrainBack]: "The brain can be used again. The design is not filed in it yet.",
  [WaitOutcome.Expired]: "The design is still waiting for approval.",
  [WaitOutcome.Settled]: "The design was approved or rejected another way, or its session is gone. Nothing is left to do.",
};

function createDefaultDeps(): BrainCommandDeps {
  return {
    ...createDefaultWaitDeps(),
    ...createDefaultSetupDeps(),
    sessionsPath: join(homedir(), ...MUGGLE_DO_SESSIONS_PATH_SEGMENTS),
    print: (line) => process.stdout.write(`${line}\n`),
    printError: (line) => process.stderr.write(`${line}\n`),
  };
}

/** Runs one command, turning any failure into a message and a failing exit code. */
export async function runBrainCommand(run: BrainCommandRun, deps: BrainCommandDeps = createDefaultDeps()): Promise<void> {
  try {
    process.exitCode = await run(deps);
  } catch (error) {
    deps.printError(`muggle brain: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = BrainExitCode.Failure;
  }
}

const printJson = (deps: BrainCommandDeps, value: unknown): void => deps.print(JSON.stringify(value, null, 2));

/** `muggle brain setup`: the question in a terminal, or its plan and evidence for an agent. */
export const brainSetup = (flags: BrainSetupFlags): BrainCommandRun => async (deps) => {
  if (flags.json) printJson(deps, buildSetupPlan(deps));
  else if (process.stdin.isTTY) await runBrainStep();
  else throw new Error("There is no terminal to ask in. Use `muggle brain setup --json`.");
  return BrainExitCode.Success;
};

function printConnection(result: ConnectResult, deps: BrainCommandDeps): void {
  if (result.outcome === ConnectOutcome.Refused) {
    deps.printError(result.message);
    return;
  }
  if (!result.brain) deps.print(`No brain is used ${result.isForThisRepositoryOnly ? "for this repository" : "by default"}.`);
  printConnected(result, deps.print);
  if (!result.draftMap) return;
  deps.print("It has no map yet. This draft describes it as it stands; once the user approves it, save it to a file and connect again with --map <file>:");
  deps.print(formatBrainMap(result.draftMap));
}

/** `muggle brain connect`: checks a place and saves it. */
export const brainConnect = (place: string | undefined, flags: BrainConnectFlags): BrainCommandRun => (deps) => {
  const request = toConnectRequest({ ...flags, ...(place === undefined ? {} : { place: place }) }, deps.cwd);
  const result = "outcome" in request ? request : connectBrain(request, deps);
  if (flags.json) printJson(deps, result);
  else printConnection(result, deps);
  return result.outcome === ConnectOutcome.Connected ? BrainExitCode.Success : BrainExitCode.Failure;
};

const lookUp = (deps: BrainCommandDeps, namedPlace?: string): BrainResolution =>
  resolveBrain({
    cwd: deps.cwd,
    dataDir: deps.dataDir,
    homeDirectory: deps.homeDirectory,
    ...(namedPlace === undefined ? {} : { namedPlace: namedPlace }),
  });

/** `muggle brain resolve`: the brain for this repository. Every status is an answer, so each exits 0. */
export const brainResolve = (flags: BrainResolveFlags): BrainCommandRun => (deps) => {
  const resolution = lookUp(deps, flags.named);
  const opened = openBrain(resolution, deps);
  const connection = "brain" in resolution ? resolution.brain : "candidate" in resolution ? resolution.candidate : undefined;
  const answer = {
    status: opened.status,
    rule: resolution.rule,
    ...("namedPlace" in resolution ? { namedPlace: resolution.namedPlace } : {}),
    ...(connection ? { kind: connection.kind, location: connection.location, name: connection.name } : {}),
    ...(opened.status === BrainResolutionStatus.Ready ? { sections: opened.brain.sections, map: opened.brain.map ?? null } : {}),
  };
  if (flags.json) printJson(deps, answer);
  else {
    deps.print(`status=${answer.status}`);
    deps.print(`rule=${answer.rule}`);
    if (connection) deps.print(`${connection.kind}=${connection.location}`);
    else if (answer.namedPlace !== undefined) deps.print(`named=${answer.namedPlace}`);
    if (opened.status === BrainResolutionStatus.Ready && opened.brain.map) deps.print(`\n${formatBrainMap(opened.brain.map)}`);
  }
  return BrainExitCode.Success;
};

// The place a cycle recorded counts as named, as it did when the cycle looked it up.
function openHere(deps: BrainCommandDeps): OpenBrain {
  const opened = openBrain(lookUp(deps, readRecordedPlace(deps.cwd, deps.sessionsPath)), deps);
  if (opened.status === BrainResolutionStatus.Ready) return opened.brain;
  throw new Error(opened.status === BrainResolutionStatus.None ? "No brain is connected here." : `The brain cannot be used now: ${opened.status}.`);
}

/** `muggle brain find`: the documents that hold the words, best first. */
export const brainFind = (words: string[]): BrainCommandRun => (deps) => {
  const { hits, isIncomplete } = findDocuments(openHere(deps), words.join(" "));
  if (hits.length === 0) deps.print("No document holds these words.");
  for (const hit of hits) {
    deps.print(`${hit.path}:${hit.lineNumber}  ${hit.title}`);
    deps.print(`    ${hit.excerpt}`);
  }
  if (isIncomplete) deps.print("More may match: some documents were not listed or could not be searched.");
  return BrainExitCode.Success;
};

/** `muggle brain read`: one document, as stored. */
export const brainRead = (path: string): BrainCommandRun => (deps) => {
  const document = readDocument(openHere(deps), path);
  if (!document) throw new Error(`There is no ${path} in the brain.`);
  deps.print(document.text);
  return BrainExitCode.Success;
};

/** `muggle brain submit`: files the slot's design. */
export const brainSubmit = (flags: BrainSlotFlags): BrainCommandRun => (deps) => {
  const { documentPath, hasApprovalBox } = submitDesign(resolveSlotPath(flags.slot), deps);
  deps.print(`document=${documentPath}`);
  deps.print(
    hasApprovalBox
      ? "The customer approves it by ticking the box at its end, or by saying so in a session."
      : "Others can edit this folder, so it has no approval box. The customer approves it by saying so in a session.",
  );
  return BrainExitCode.Success;
};

/** `muggle brain show`: the filed design as it reads now. */
export const brainShow = (flags: BrainShowFlags): BrainCommandRun => (deps) => {
  const design = showDesign(resolveSlotPath(flags.slot), deps);
  if (flags.json) printJson(deps, design);
  else {
    deps.print(design.text);
    deps.print(`version=${design.version}`);
  }
  return BrainExitCode.Success;
};

/** `muggle brain wait`: ends when there is something to act on. */
export const brainWait = (flags: BrainSlotFlags): BrainCommandRun => async (deps) => {
  const outcome = await waitForApproval(resolveSlotPath(flags.slot), deps);
  deps.print(`outcome=${outcome}`);
  deps.print(WAIT_MESSAGES[outcome]);
  return WAIT_EXIT_CODES[outcome];
};

/** `muggle brain approve`: records an approval the customer gave. */
export const brainApprove = (flags: BrainApproveFlags): BrainCommandRun => (deps) => {
  const method = Object.values(ApprovalMethod).find((candidate) => candidate === flags.by);
  if (!method) throw new Error(`--by must be one of ${Object.values(ApprovalMethod).join(", ")}.`);
  if (flags.seen !== undefined && method !== ApprovalMethod.Session) throw new Error("--seen goes with --by session.");
  const { wasAlreadyApproved } = approveDesign(resolveSlotPath(flags.slot), method, deps, flags.seen);
  deps.print(wasAlreadyApproved ? "This design was approved already." : "Approved. The slot's design.md now holds the approved text.");
  return BrainExitCode.Success;
};

/** `muggle brain reject`: records that the customer rejected the design. */
export const brainReject = (flags: BrainSlotFlags): BrainCommandRun => (deps) => {
  rejectDesign(resolveSlotPath(flags.slot), deps);
  deps.print("Rejected. Nothing is built.");
  return BrainExitCode.Success;
};

/** `muggle brain propose`: saves something for the user to approve, or lists what waits. */
export const brainPropose = (flags: BrainProposeFlags): BrainCommandRun => (deps) => {
  const { slot, title, file } = flags;
  const isDecision = title !== undefined || file !== undefined;
  if ([isDecision, flags.implemented, flags.list].filter(Boolean).length !== 1 || (flags.list && slot !== undefined)) {
    throw new Error("Use one of: --slot with --title and --file, --slot with --implemented, or --list.");
  }
  if (flags.list) {
    const proposals = listProposals(deps);
    if (proposals.length === 0) deps.print("No proposal is waiting.");
    for (const { id, kind, stage, title: proposedTitle, slotName } of proposals) {
      const label = kind === ProposalKind.Implemented ? `Mark the design implemented and record its decisions: ${proposedTitle}` : proposedTitle;
      deps.print(`${id}  ${label} (from ${slotName}${stage === ProposalStage.InPullRequest ? "; in a pull request" : ""})`);
    }
    return BrainExitCode.Success;
  }
  if (slot === undefined) throw new Error("--slot is needed.");
  const slotPath = resolveSlotPath(slot);
  if (flags.implemented) {
    const proposal = proposeImplemented(slotPath, deps);
    const message = proposal?.stage === ProposalStage.Recorded ? `${proposal.id} is in the brain already.` : `proposal=${proposal?.id}`;
    deps.print(proposal ? message : "This change had no design approved in a brain, so there is nothing to propose.");
    return BrainExitCode.Success;
  }
  if (title === undefined || file === undefined) throw new Error("--title and --file go together.");
  deps.print(`proposal=${proposeDecision(slotPath, title, readFileSync(resolve(deps.cwd, file), "utf8"), deps).id}`);
  return BrainExitCode.Success;
};

function printRecorded({ recorded }: RecordResult, deps: BrainCommandDeps): number {
  if (recorded.length === 0) deps.print("Nothing approved to record.");
  for (const { title, writtenPaths, failure } of recorded) {
    for (const path of writtenPaths) deps.print(`wrote ${path}`);
    if (failure !== undefined) deps.printError(`Not written: ${title}. ${failure} It is kept as a proposal.`);
    else if (writtenPaths.length === 0) deps.print(`Already recorded: ${title}`);
  }
  return recorded.some(({ failure }) => failure !== undefined) ? BrainExitCode.Failure : BrainExitCode.Success;
}

/** `muggle brain record`: writes what was approved. */
export const brainRecord = (flags: BrainRecordFlags): BrainCommandRun => (deps) => {
  if ((flags.slot === undefined) === (flags.approved === undefined)) throw new Error("Use one of --slot or --approved.");
  const worktree = flags.worktree === undefined ? undefined : resolve(deps.cwd, flags.worktree);
  return printRecorded(
    flags.approved === undefined ? recordSlot(resolveSlotPath(flags.slot ?? ""), worktree, deps) : recordApproved(flags.approved, worktree, deps),
    deps,
  );
};

/** `owner/repo` as the repository it names: this one when its path matches, else one on GitHub. */
function toTarget(repo: string, cwd: string): LeakTarget {
  const ownKey = resolveRepositoryKey(cwd);
  const isOwn = ownKey !== undefined && ownKey.slice(ownKey.indexOf("/") + 1).toLowerCase() === repo.toLowerCase();
  if (isOwn) return { repositoryKey: ownKey };
  return /^[^/\s]+\/[^/\s]+$/.test(repo) ? { repositoryKey: `${GITHUB_HOST}/${repo}` } : {};
}

function describeVisibility(target: LeakTarget, deps: BrainCommandDeps): RepositoryVisibility {
  const visibility = target.repositoryKey === undefined ? RepositoryVisibility.Unknown : checkPublishTarget(target.repositoryKey, deps).visibility;
  return visibility === RepositoryVisibility.Internal ? RepositoryVisibility.Private : visibility;
}

/** `muggle brain check`: who can see a repository, or whether a text or a push gives a private brain away. */
export const brainCheck = (flags: BrainCheckFlags): BrainCommandRun => (deps) => {
  const { repo, text, push } = flags;
  if ((repo === undefined) === !push || (push && text !== undefined)) throw new Error("Use --push, or --repo with or without --text.");
  let contents: PushContents;
  if (repo === undefined) contents = readPushContents({ cwd: deps.cwd }, deps);
  else {
    const target = toTarget(repo, deps.cwd);
    if (text === undefined) {
      deps.print(`target=${describeVisibility(target, deps)}`);
      return BrainExitCode.Success;
    }
    contents = { targets: [target], texts: [{ label: "the text", text: readFileSync(resolve(deps.cwd, text), "utf8"), kind: TextKind.Prose }] };
  }
  const namedPlace = readRecordedPlace(deps.cwd, deps.sessionsPath);
  const check = checkLeak(
    {
      cwd: deps.cwd,
      ...(namedPlace === undefined ? {} : { namedPlace: namedPlace }),
      ...contents,
      exemptText: readRequestWording(deps.cwd, deps.sessionsPath),
    },
    deps,
  );
  const refusal = describeLeakCheck(check);
  if (refusal === undefined) {
    deps.print("Nothing gives a private brain away.");
    return BrainExitCode.Success;
  }
  deps.printError(refusal);
  return BrainExitCode.Failure;
};
