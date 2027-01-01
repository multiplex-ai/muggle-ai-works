/**
 * Terminal rendering of the knowledge-base question. Wording, checks and storage live in `src/brain/setup`, which the
 * agent surface uses too.
 */

import { formatBrainMap } from "../../brain/map/brainMap.js";
import { BrainEditors, BrainKind } from "../../brain/setting/types.js";
import { connectBrain, inspectPlace } from "../../brain/setup/connectBrain.js";
import { findUnacceptedWarning } from "../../brain/setup/publishing.js";
import { createDefaultSetupDeps } from "../../brain/setup/setupDeps.js";
import { buildSetupPlan, isBrainAnswered } from "../../brain/setup/setupPlan.js";
import {
  ConnectOutcome,
  SetupChoice,
  type ConnectRequest,
  type ConnectSuccess,
  type SetupDeps,
  type SetupPlan,
} from "../../brain/setup/types.js";
import type { PrintLine } from "../llm-source/llm-source-command-types.js";
import { createTerminalPrompter } from "../llm-source/llm-source-terminal-step.js";
import type { BrainPrompter } from "./brain-terminal-types.js";

const PLACE_QUESTIONS: Readonly<Record<Exclude<SetupChoice, SetupChoice.NotNow>, string>> = {
  [SetupChoice.Folder]: "Folder",
  [SetupChoice.GitRepository]: "Git URL",
  [SetupChoice.CreateOne]: "New folder to create",
};

async function askChoice(prompter: BrainPrompter, plan: SetupPlan, print: PrintLine): Promise<SetupChoice> {
  const enterHint = plan.suggestedChoice ? " (press Enter for the suggested place)" : "";
  for (;;) {
    const answer = (await prompter.ask(`Choose 1-${plan.options.length}${enterHint}: `)).trim();
    if (answer === "" && plan.suggestedChoice) return plan.suggestedChoice;
    const picked = /^\d+$/.test(answer) ? plan.options[Number(answer) - 1] : undefined;
    if (picked) return picked.choice;
    print(`Enter a number between 1 and ${plan.options.length}.`);
  }
}

async function askYesNo(prompter: BrainPrompter, question: string, print: PrintLine): Promise<boolean> {
  for (;;) {
    const answer = (await prompter.ask(`${question} [y/n]: `)).trim().toLowerCase();
    if (answer === "y" || answer === "yes") return true;
    if (answer === "n" || answer === "no") return false;
    print("Enter y or n.");
  }
}

/** Says what was connected, for how much of the user's work, and how to share it. */
export function printConnected(result: ConnectSuccess, print: PrintLine): void {
  if (!result.brain) return;
  print(`Connected${result.isForThisRepositoryOnly ? " for this repository only" : ""}: ${result.brain.location}`);
  if (result.isPushUnverified) print("It can be read, but whether you can push to it could not be checked.");
  if (!("brain" in result.resolution) || result.resolution.brain.location !== result.brain.location) {
    print("This repository has a choice of its own, which still applies here.");
  }
  if (result.instructionLine) {
    print("To share it with everyone working in this private repository, add this line to its AGENTS.md:");
    print(`  ${result.instructionLine}`);
  }
}

// Undefined means the user left the place empty: nothing was saved.
async function askAndConnect(
  prompter: BrainPrompter,
  choice: Exclude<SetupChoice, SetupChoice.NotNow>,
  plan: SetupPlan,
  deps: SetupDeps,
  print: PrintLine,
): Promise<{ request: ConnectRequest; result: ConnectSuccess } | undefined> {
  const kind = choice === SetupChoice.GitRepository ? BrainKind.Git : BrainKind.Folder;
  const shouldCreate = choice === SetupChoice.CreateOne;
  const suggested = shouldCreate ? undefined : plan.evidence.find((evidence) => evidence.brain.kind === kind)?.brain.location;
  for (;;) {
    const hint = suggested ? `${suggested}; - to cancel` : "Enter to cancel";
    const typed = (await prompter.ask(`${PLACE_QUESTIONS[choice]} [${hint}]: `)).trim().replace(/^(['"])(.*)\1$/, "$2");
    if (typed === "-" || (!typed && !suggested)) return undefined;
    const place = typed || suggested || "";
    const inspected = inspectPlace(place, shouldCreate, deps);
    if ("outcome" in inspected) {
      print(inspected.message);
      continue;
    }
    if (inspected.place.kind !== kind) {
      print(kind === BrainKind.Git ? "That is a folder. Enter an https or ssh Git URL." : "That is a Git URL. Enter a folder.");
      continue;
    }
    const warning = findUnacceptedWarning(inspected, inspected.isForThisRepositoryOnly, deps);
    if (warning) {
      print(warning);
      if (!(await askYesNo(prompter, "Use it anyway?", print))) continue;
    }
    const request: ConnectRequest = { place: place, shouldCreate: shouldCreate, isPublicationAccepted: warning !== undefined };
    if (kind === BrainKind.Folder) {
      request.editors = (await askYesNo(prompter, plan.editorsQuestion, print)) ? BrainEditors.Shared : BrainEditors.OnlyMe;
    }
    const result = connectBrain(request, deps);
    if (result.outcome === ConnectOutcome.Connected) return { request: request, result: result };
    print(result.message);
  }
}

/** Explains what a knowledge base is for, asks where the user keeps theirs, and saves the answer. */
export async function askBrainSetup(
  prompter: BrainPrompter,
  deps: SetupDeps,
  print: PrintLine = (line) => console.log(line),
): Promise<void> {
  const plan = buildSetupPlan(deps);
  print("");
  plan.explanation.forEach((sentence) => print(sentence));
  print("");
  print(plan.question);
  plan.options.forEach((option, index) => {
    print(`  ${option.choice === plan.suggestedChoice ? "*" : " "} ${index + 1}. ${option.label}`);
    print(`       ${option.description}`);
  });
  if (plan.evidence[0]) print(`Suggested: ${plan.evidence[0].brain.location} (${plan.evidence[0].detail})`);
  print(plan.note);

  const choice = await askChoice(prompter, plan, print);
  if (choice === SetupChoice.NotNow) {
    const hasAnswerToSave = plan.options.some((option) => option.choice === choice && option.command !== undefined);
    if (hasAnswerToSave) connectBrain({ isNone: true }, deps);
    print(hasAnswerToSave ? "Designs stay in the repository being changed. Run `muggle brain setup` whenever you want one." : "Nothing changed.");
    return;
  }

  const connected = await askAndConnect(prompter, choice, plan, deps, print);
  if (!connected) {
    print("Nothing changed.");
    return;
  }
  printConnected(connected.result, print);
  const { draftMap, brain } = connected.result;
  if (!draftMap || !brain) return;
  print("It has no map yet. This one describes it as it stands:");
  print("");
  const mapText = formatBrainMap(draftMap);
  print(mapText);
  const answer = (await prompter.ask(`Add it as ${brain.mapPath}? Nothing else is changed. [y/N]: `)).trim();
  if (!/^y(?:es)?$/i.test(answer)) {
    print("No map was added.");
    return;
  }
  const mapped = connectBrain({ ...connected.request, approvedMapText: mapText }, deps);
  print(mapped.outcome === ConnectOutcome.Refused ? mapped.message : `Added ${brain.mapPath}.`);
}

/** Asks the setup question in this terminal. */
export async function runBrainStep(): Promise<void> {
  const prompter = createTerminalPrompter();
  try {
    await askBrainSetup(prompter, createDefaultSetupDeps());
  } finally {
    prompter.close();
  }
}

/** Asks the setup question unless it was already answered, "not now" included. */
export async function runBrainStepOnce(): Promise<void> {
  if (!isBrainAnswered(createDefaultSetupDeps())) await runBrainStep();
}
