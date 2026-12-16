/**
 * Build the plan `muggle local setup` shows before it changes anything, and run it.
 */

import { DEFAULT_LOCAL_LLM_BASE_URL, isValidLocalBaseUrl } from "../../../packages/mcps/src/index.js";

import {
  BYTES_PER_GB,
  CLOUD_SCOPE_NOTE,
  LOCAL_SETUP_OUTCOME_LABELS,
  LOCAL_SETUP_STEP_STATE_LABELS,
  LOCAL_SETUP_STEP_TITLES,
  PROOF_ONLY_STEP_IDS,
} from "./local-setup-constants.js";
import { listLocalSetupSteps } from "./local-setup-steps.js";
import {
  LocalSetupStepId,
  LocalSetupStepOutcome,
  LocalSetupStepState,
  ModelMeasurement,
  type ILocalSetupContext,
  type ILocalSetupDependencies,
  type ILocalSetupOptions,
  type ILocalSetupPlan,
  type ILocalSetupReport,
  type ILocalSetupStep,
  type IModelChoice,
  type IPlannedStep,
  type IPreparedLocalSetup,
  type IStepReport,
} from "./local-setup-types.js";
import { describeMachine, readMachineProfile } from "./machine-profile.js";
import { buildDerivedModelTag, chooseModel } from "./model-tier.js";
import { findListedModel, listOllamaModels } from "./ollama-client.js";

function assertValidOptions(options: ILocalSetupOptions): void {
  if (options.baseUrl === undefined) {
    return;
  }
  if (!isValidLocalBaseUrl(options.baseUrl)) {
    throw new Error("--base-url must be the http(s) URL of an OpenAI-compatible endpoint, e.g. http://gpu-server:11434/v1.");
  }
  if (!options.model?.trim()) {
    throw new Error("--base-url needs --model <name>: the model the team server serves.");
  }
}

function describeModelLine(plan: Omit<ILocalSetupPlan, "summaryLines">): string {
  const model = plan.choice.model as string;
  if (plan.isTeamServer) {
    return `${model}, served by ${plan.studioBaseUrl}`;
  }
  const sizePart = plan.choice.sizeOnDiskGb === undefined ? "size on disk known after the pull" : `${plan.choice.sizeOnDiskGb} GB on disk`;
  const freePart = plan.machine.freeDiskGb === undefined ? "available disk unknown" : `${plan.machine.freeDiskGb} GB available`;
  const labelPart = plan.choice.measurement === ModelMeasurement.Measured ? "" : ", not measured by Muggle";
  return `${model} (${sizePart}, ${freePart})${labelPart}; runs as ${plan.modelTag}`;
}

/**
 * The plan as printed.
 * @param plan - The plan, before its lines are attached.
 *
 * Output shape: `["Machine: NVIDIA GeForce RTX 5090 (32 GB); ...", "Model: qwen3.8:27b (17 GB on disk, 812 GB available); runs as muggle-qwen3.8-27b", "Why: ...", "Steps:", "  1. Machine (in place): ...", ...]`
 */
export function renderPlanLines(plan: Omit<ILocalSetupPlan, "summaryLines">): string[] {
  const lines = [`Machine: ${describeMachine(plan.machine)}`];
  if (!plan.choice.model) {
    lines.push(plan.choice.reason);
    return lines;
  }
  lines.push(`Model: ${describeModelLine(plan)}`, `Why: ${plan.choice.reason}`, "Steps:");
  plan.steps.forEach((plannedStep, stepIndex) => {
    lines.push(`  ${stepIndex + 1}. ${plannedStep.title} (${LOCAL_SETUP_STEP_STATE_LABELS[plannedStep.state]}): ${plannedStep.action}`);
  });
  lines.push(CLOUD_SCOPE_NOTE);
  return lines;
}

async function measurePulledModelSize(
  dependencies: ILocalSetupDependencies,
  choice: IModelChoice,
  isTeamServer: boolean,
): Promise<IModelChoice> {
  if (!choice.model || choice.sizeOnDiskGb !== undefined || isTeamServer) {
    return choice;
  }
  const pulledModel = findListedModel(await listOllamaModels(dependencies), choice.model);
  return pulledModel ? { ...choice, sizeOnDiskGb: Math.round(pulledModel.sizeBytes / BYTES_PER_GB) } : choice;
}

/**
 * Read the machine, choose the model, and ask each step whether its result is already in place.
 * Changes nothing.
 *
 * @param options - The command's flags.
 * @param dependencies - Everything the steps touch.
 * @throws When `--base-url` is not an http(s) URL or comes without `--model`.
 */
export async function prepareLocalSetup(
  options: ILocalSetupOptions,
  dependencies: ILocalSetupDependencies,
): Promise<IPreparedLocalSetup> {
  assertValidOptions(options);
  const machine = await readMachineProfile(dependencies);
  const isTeamServer = options.baseUrl !== undefined;
  const choice = await measurePulledModelSize(dependencies, chooseModel(machine, options.model), isTeamServer);
  const studioBaseUrl = options.baseUrl ?? DEFAULT_LOCAL_LLM_BASE_URL;

  if (!choice.model) {
    const machineStep: IPlannedStep = {
      stepId: LocalSetupStepId.Machine,
      title: LOCAL_SETUP_STEP_TITLES[LocalSetupStepId.Machine],
      state: LocalSetupStepState.InPlace,
      action: describeMachine(machine),
    };
    const planBody = { machine: machine, choice: choice, studioBaseUrl: studioBaseUrl, isTeamServer: isTeamServer, steps: [machineStep] };
    return { plan: { ...planBody, summaryLines: renderPlanLines(planBody) } };
  }

  const modelTag = isTeamServer ? choice.model : buildDerivedModelTag(choice.model);
  const context: ILocalSetupContext = {
    dependencies: dependencies,
    machine: machine,
    choice: choice,
    modelTag: modelTag,
    studioBaseUrl: studioBaseUrl,
    isTeamServer: isTeamServer,
  };
  const steps: IPlannedStep[] = [];
  for (const setupStep of listLocalSetupSteps()) {
    steps.push({ stepId: setupStep.stepId, title: setupStep.title, ...(await setupStep.inspect(context)) });
  }
  const planBody = {
    machine: machine,
    choice: choice,
    modelTag: modelTag,
    studioBaseUrl: studioBaseUrl,
    isTeamServer: isTeamServer,
    steps: steps,
    launchCommand: isTeamServer ? undefined : `ollama launch claude --model ${modelTag}`,
  };
  return { plan: { ...planBody, summaryLines: renderPlanLines(planBody) }, context: context };
}

/**
 * Whether the run would change anything, as opposed to only proving what is in place.
 * @param plan - The plan.
 */
export function hasChangesToMake(plan: ILocalSetupPlan): boolean {
  return plan.steps.some(
    (plannedStep) => plannedStep.state === LocalSetupStepState.ToRun && !PROOF_ONLY_STEP_IDS.includes(plannedStep.stepId),
  );
}

/**
 * One step's report as a line.
 *
 * Output shape: `  3. Model: done — muggle-qwen3.8-27b: 65536 tokens of context, 100% on the GPU.`
 */
export function formatStepReport(stepReport: IStepReport, stepIndex: number): string {
  return `  ${stepIndex + 1}. ${stepReport.title}: ${LOCAL_SETUP_OUTCOME_LABELS[stepReport.outcome]} — ${stepReport.detail}`;
}

function buildClosingLine(plan: ILocalSetupPlan, failedStep: IStepReport | undefined): string {
  if (failedStep) {
    return `Stopped at ${failedStep.title}. Fix what it names, then run \`muggle local setup\` again; steps already in place are skipped.`;
  }
  if (plan.launchCommand) {
    return `Done. Studio runs on ${plan.modelTag}. Open Claude Code on the local model with: ${plan.launchCommand}`;
  }
  return `Done. Studio runs on ${plan.modelTag} at ${plan.studioBaseUrl}.`;
}

async function runPlannedStep(
  context: ILocalSetupContext,
  plannedStep: IPlannedStep,
  setupStep: ILocalSetupStep,
  isStopped: boolean,
): Promise<IStepReport> {
  const reportBase = { stepId: plannedStep.stepId, title: plannedStep.title };
  if (plannedStep.state === LocalSetupStepState.NotApplicable) {
    return { ...reportBase, outcome: LocalSetupStepOutcome.NotApplicable, detail: plannedStep.action };
  }
  if (plannedStep.state === LocalSetupStepState.InPlace) {
    return { ...reportBase, outcome: LocalSetupStepOutcome.Skipped, detail: plannedStep.action };
  }
  if (isStopped) {
    return { ...reportBase, outcome: LocalSetupStepOutcome.NotRun, detail: "An earlier step failed." };
  }
  try {
    const runOutcome = await setupStep.run(context);
    return {
      ...reportBase,
      outcome: runOutcome.isSuccessful ? LocalSetupStepOutcome.Done : LocalSetupStepOutcome.Failed,
      detail: runOutcome.detail,
    };
  } catch (error) {
    return { ...reportBase, outcome: LocalSetupStepOutcome.Failed, detail: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Run every step not yet in place, in order, stopping at the first failure.
 * @param prepared - The plan and its context.
 * @param onStepReport - Called as each step finishes, for progress output.
 * @returns The report; when no model was chosen, no step runs.
 */
export async function runLocalSetup(
  prepared: IPreparedLocalSetup,
  onStepReport: (stepReport: IStepReport, stepIndex: number) => void = () => undefined,
): Promise<ILocalSetupReport> {
  const plan = prepared.plan;
  if (!prepared.context) {
    return { plan: plan, steps: [], isComplete: false, closingLine: plan.choice.reason };
  }

  const setupSteps = listLocalSetupSteps();
  const stepReports: IStepReport[] = [];
  let failedStep: IStepReport | undefined;
  for (const [stepIndex, plannedStep] of plan.steps.entries()) {
    const stepReport = await runPlannedStep(prepared.context, plannedStep, setupSteps[stepIndex], failedStep !== undefined);
    if (stepReport.outcome === LocalSetupStepOutcome.Failed) {
      failedStep = stepReport;
    }
    stepReports.push(stepReport);
    onStepReport(stepReport, stepIndex);
  }
  return {
    plan: plan,
    steps: stepReports,
    isComplete: failedStep === undefined,
    closingLine: buildClosingLine(plan, failedStep),
  };
}
