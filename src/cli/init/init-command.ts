/**
 * Init command — the first-run walkthrough that explains Muggle Test and
 * writes the user's preferences.
 *
 * Three modes share one engine: an interactive terminal wizard, a JSON emit for
 * an agent front-end to render as native pickers, and an apply step that persists
 * answers from either surface in a single write.
 */

import { readFileSync } from "fs";
import { createInterface } from "node:readline/promises";

import {
  OnboardingBlanketChoice,
  PreferenceKey,
  applyOnboardingAnswers,
  buildOnboardingPlan,
  needsOnboarding,
  resolvePreferences,
  type IOnboardingAnswers,
  type IOnboardingApplyResult,
} from "../../../packages/mcps/src/index.js";

import { USER_WORKFLOW_PATH } from "../../ci-workflow/constants.js";
import { WATCH_SERVICE_QUIET_OUTCOMES } from "../../watch/constants.js";
import { applyWatchServiceChoice, createDefaultWatchServiceInstallDeps } from "../../watch/install-service.js";
import { applyCiWorkflowPreference } from "./ci-question.js";
import { CiOfferOutcome, type AskQuestion } from "./ci-question-types.js";
import { runBrainStepOnce } from "../brain/brain-terminal-step.js";
import { runLlmSourceStep } from "../llm-source/llm-source-terminal-step.js";
import { runTerminalWalkthrough } from "./init-terminal-wizard.js";
import type { IInitOptions } from "./init-types.js";

function isBlanketChoice(value: unknown): value is OnboardingBlanketChoice {
  return Object.values(OnboardingBlanketChoice).includes(value as OnboardingBlanketChoice);
}

/**
 * Parse and validate an answers file.
 *
 * @throws When the file is not JSON, names an unknown disposition, or names an unknown key.
 */
function parseAnswersFile(filePath: string): IOnboardingAnswers {
  const parsed = JSON.parse(readFileSync(filePath, "utf-8")) as Partial<IOnboardingAnswers>;

  if (!isBlanketChoice(parsed.blanket)) {
    throw new Error(
      `Answers file must set "blanket" to one of: ${Object.values(OnboardingBlanketChoice).join(", ")}`,
    );
  }

  const validKeys = Object.values(PreferenceKey) as string[];
  for (const key of parsed.selectedToggleKeys ?? []) {
    if (!validKeys.includes(key)) {
      throw new Error(`Unknown preference key in selectedToggleKeys: ${key}`);
    }
  }

  return {
    blanket: parsed.blanket,
    selectedToggleKeys: parsed.selectedToggleKeys,
    choices: parsed.choices,
  };
}

function reportOutcome(result: IOnboardingApplyResult): void {
  if (result.skip && !result.skip.isRetired) {
    console.log("Skipped. Muggle will offer this again next session.");
    return;
  }

  if (result.skip) {
    console.log("Skipped. Muggle will not ask again — run `muggle init` whenever you want it.");
    return;
  }

  const summary = Object.entries(result.preferences)
    .map(([key, value]) => `${key}=${value}`)
    .join(" ");
  console.log("");
  console.log("Preferences saved.");
  console.log(summary);
}

const CI_OFFER_REPORT: Record<CiOfferOutcome, string | null> = {
  [CiOfferOutcome.Installed]: `Added ${USER_WORKFLOW_PATH} — commit it, and every pull request here will owe a passing walkthrough comment.`,
  [CiOfferOutcome.Declined]: "Left CI alone. Run `muggle ci-install` whenever you want it.",
  [CiOfferOutcome.Deferred]: "This repo has no Muggle E2E check in CI yet — run `muggle ci-install` to add it.",
  [CiOfferOutcome.TurnedOff]: null,
  [CiOfferOutcome.AlreadyInstalled]: null,
  [CiOfferOutcome.Updated]: `Updated ${USER_WORKFLOW_PATH} from an earlier Muggle release — commit it.`,
  [CiOfferOutcome.NotApplicable]: null,
};

/**
 * Act on the saved `autoInstallCiWorkflow` value in the current repository, and report what it did.
 *
 * @param ask - Prompts the user; `null` on the agent surface, where the answers arrived as a file.
 */
async function runCiOffer(ask: AskQuestion | null): Promise<void> {
  const preference = resolvePreferences()[PreferenceKey.AutoInstallCiWorkflow];
  const line = CI_OFFER_REPORT[await applyCiWorkflowPreference(preference, process.cwd(), ask)];
  if (line) {
    console.log("");
    console.log(line);
  }
}

/**
 * Act on the `autoInstallWatchService` value just chosen, reporting only when something was installed,
 * removed, or went wrong: `never` switches a scheduled watch off, keeping its ledger.
 */
function runWatchServiceOffer(): void {
  const report = applyWatchServiceChoice(
    resolvePreferences()[PreferenceKey.AutoInstallWatchService],
    createDefaultWatchServiceInstallDeps(),
    true,
  );
  if (WATCH_SERVICE_QUIET_OUTCOMES.has(report.outcome)) return;
  console.log("");
  console.log(`Muggle Watch ${report.outcome}: ${report.detail}`);
}

/** Run the CI offer with a terminal prompt for `ask`. */
async function runInteractiveCiOffer(): Promise<void> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    await runCiOffer((q) => rl.question(q));
  } finally {
    rl.close();
  }
}

/**
 * Execute the init command.
 * @param options - Command options.
 */
export async function initCommand(options: IInitOptions): Promise<void> {
  if (options.json) {
    console.log(JSON.stringify(buildOnboardingPlan(), null, 2));
    return;
  }

  if (options.apply) {
    try {
      reportOutcome(applyOnboardingAnswers(parseAnswersFile(options.apply)));
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
      return;
    }
    await runCiOffer(null);
    runWatchServiceOffer();
    return;
  }

  if (!process.stdin.isTTY) {
    console.error(
      "`muggle init` needs an interactive terminal. Use `--json` to render the walkthrough elsewhere and `--apply <file>` to save the answers.",
    );
    process.exitCode = 1;
    return;
  }

  if (!needsOnboarding()) {
    console.log("Muggle is already set up. Re-running the walkthrough — your current values are pre-selected.");
  }

  const onboardingOutcome = applyOnboardingAnswers(await runTerminalWalkthrough());
  reportOutcome(onboardingOutcome);
  if (!onboardingOutcome.skip) {
    await runLlmSourceStep();
  }
  await runInteractiveCiOffer();
  if (!onboardingOutcome.skip) {
    await runBrainStepOnce();
  }
  runWatchServiceOffer();
}
