import { describe, expect, it } from "vitest";

import { LlmSource } from "../../../../packages/mcps/src/index.js";
import { HostId } from "../../../../packages/mcps/src/shared/hosts/types.js";
import { executeLocalSetupCommand } from "../../../cli/local-setup/local-setup-command.js";
import { prepareLocalSetup, runLocalSetup } from "../../../cli/local-setup/local-setup-plan.js";
import {
  LocalSetupStepId,
  LocalSetupStepOutcome,
  LocalSetupStepState,
  type ILocalSetupPlan,
  type ILocalSetupReport,
} from "../../../cli/local-setup/local-setup-types.js";
import {
  commandLines,
  createCapturedIo,
  createFakeMachine,
  inPlaceState,
  type IFakeMachine,
} from "./support/fake-local-setup-machine.js";

const LAUNCH_COMMAND = "ollama launch claude --model muggle-qwen3.8-27b";

/** Commands that read the machine and change nothing. */
const READ_ONLY_COMMAND_LINES = ["nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits", "ollama --version"];

function stateOf(plan: ILocalSetupPlan, stepId: LocalSetupStepId): LocalSetupStepState | undefined {
  return plan.steps.find((plannedStep) => plannedStep.stepId === stepId)?.state;
}

function outcomeOf(report: ILocalSetupReport, stepId: LocalSetupStepId): LocalSetupStepOutcome | undefined {
  return report.steps.find((stepReport) => stepReport.stepId === stepId)?.outcome;
}

function detailOf(report: ILocalSetupReport, stepId: LocalSetupStepId): string {
  return report.steps.find((stepReport) => stepReport.stepId === stepId)?.detail ?? "";
}

async function runSetup(fakeMachine: IFakeMachine, options = {}): Promise<ILocalSetupReport> {
  return runLocalSetup(await prepareLocalSetup(options, fakeMachine.dependencies));
}

function expectNothingChanged(fakeMachine: IFakeMachine): void {
  expect(commandLines(fakeMachine).every((commandLine) => READ_ONLY_COMMAND_LINES.includes(commandLine))).toBe(true);
  expect(fakeMachine.postedApiPaths.every((apiPath) => apiPath === "/api/show")).toBe(true);
  expect(fakeMachine.startedProcesses).toEqual([]);
  expect(fakeMachine.appliedSelections).toEqual([]);
  expect(fakeMachine.signInCount).toBe(0);
  expect(fakeMachine.hostInstallCount).toBe(0);
  expect(fakeMachine.writtenModelfiles.size).toBe(0);
}

describe("plan", () => {
  it("names the tier and its reason, the model, its size, available disk, and every step not yet in place", async () => {
    const { plan } = await prepareLocalSetup({}, createFakeMachine({ freeDiskGb: 812 }).dependencies);
    const planText = plan.summaryLines.join("\n");

    expect(plan.modelTag).toBe("muggle-qwen3.8-27b");
    expect(planText).toContain("NVIDIA GeForce RTX 5090 (32 GB)");
    expect(planText).toContain("qwen3.8:27b (17 GB on disk, 812 GB available); runs as muggle-qwen3.8-27b");
    expect(planText).toContain("NVIDIA GPU, 24 GB or more. Measured: 27 of 47 passed");
    expect(planText).toContain("winget install --exact --id Ollama.Ollama");
    expect(planText).toContain("Pull qwen3.8:27b (17 GB); create muggle-qwen3.8-27b with 65536 tokens of context (32768 when 65536 does not fit on the GPU)");
    expect(planText).toContain("Register Works in Cursor.");
    expect(planText).toContain("Sign in to Muggle AI (`muggle login`): test cases and recorded scripts live in your Muggle account.");
    expect(planText).toContain(LAUNCH_COMMAND);
    expect(planText).toContain("Not offline");
    expect(planText).toContain("Generate 192 tokens with muggle-qwen3.8-27b and check it reaches 60 tokens a second.");
    expect(plan.steps.map((plannedStep) => plannedStep.state)).toEqual([
      LocalSetupStepState.InPlace,
      LocalSetupStepState.ToRun,
      LocalSetupStepState.ToRun,
      LocalSetupStepState.ToRun,
      LocalSetupStepState.ToRun,
      LocalSetupStepState.ToRun,
      LocalSetupStepState.ToRun,
    ]);
  });

  it("installs Ollama by each platform's own path", async () => {
    const macPlan = (await prepareLocalSetup({}, createFakeMachine({ platform: "darwin", architecture: "arm64", totalMemoryGb: 64 }).dependencies)).plan;
    const linuxPlan = (await prepareLocalSetup({}, createFakeMachine({ platform: "linux" }).dependencies)).plan;

    expect(macPlan.summaryLines.join("\n")).toContain("`brew install ollama`");
    expect(macPlan.summaryLines.join("\n")).toContain("not measured by Muggle");
    expect(linuxPlan.summaryLines.join("\n")).toContain("curl -fsSL https://ollama.com/install.sh | sh");
  });

  it("reads a named model's size from Ollama once it is pulled", async () => {
    const fakeMachine = createFakeMachine({ ...inPlaceState(), pulledModels: [{ name: "qwen3:32b" }] });

    const { plan } = await prepareLocalSetup({ model: "qwen3:32b" }, fakeMachine.dependencies);

    expect(plan.summaryLines.join(" ")).toContain("qwen3:32b (17 GB on disk, 500 GB available), not measured by Muggle; runs as muggle-qwen3-32b");
  });

  it("makes no change on a dry run and prints the plan", async () => {
    const fakeMachine = createFakeMachine();
    const io = createCapturedIo(fakeMachine);

    const exitCode = await executeLocalSetupCommand({ dryRun: true }, io);

    expect(exitCode).toBe(0);
    expect(io.printedLines.join("\n")).toContain("Steps:");
    expect(io.confirmationQuestions).toEqual([]);
    expectNothingChanged(fakeMachine);
  });

  it("prints the plan as JSON for the skill, with the lines to relay", async () => {
    const fakeMachine = createFakeMachine();
    const io = createCapturedIo(fakeMachine);

    await executeLocalSetupCommand({ dryRun: true, json: true }, io);

    const printedPlan = JSON.parse(io.printedLines.join("\n")) as ILocalSetupPlan;
    expect(printedPlan.choice.model).toBe("qwen3.8:27b");
    expect(printedPlan.launchCommand).toBe(LAUNCH_COMMAND);
    expect(printedPlan.summaryLines.length).toBeGreaterThan(3);
    expectNothingChanged(fakeMachine);
  });

  it("stops before any step on a machine with no measured model, naming the two ways forward", async () => {
    const fakeMachine = createFakeMachine({ nvidiaSmiOutput: "NVIDIA GeForce RTX 4060, 8188\n" });
    const io = createCapturedIo(fakeMachine);

    const exitCode = await executeLocalSetupCommand({ yes: true }, io);

    expect(exitCode).toBe(1);
    const printedText = io.printedLines.join("\n");
    expect(printedText).toContain("No measured model fits this machine");
    expect(printedText).toContain("--model <tag>");
    expect(printedText).toContain("--base-url <url>");
    expectNothingChanged(fakeMachine);
  });

  it("points Studio at a team server without touching Ollama here", async () => {
    const fakeMachine = createFakeMachine({ pendingHostIds: [], isSignedIn: true });

    const report = await runSetup(fakeMachine, { baseUrl: "http://gpu-server:11434/v1", model: "qwen3.8:27b" });

    expect(stateOf(report.plan, LocalSetupStepId.Ollama)).toBe(LocalSetupStepState.NotApplicable);
    expect(stateOf(report.plan, LocalSetupStepId.Model)).toBe(LocalSetupStepState.NotApplicable);
    expect(stateOf(report.plan, LocalSetupStepId.Speed)).toBe(LocalSetupStepState.NotApplicable);
    expect(stateOf(report.plan, LocalSetupStepId.ClaudeCode)).toBe(LocalSetupStepState.NotApplicable);
    expect(fakeMachine.appliedSelections[0]).toMatchObject({ localBaseUrl: "http://gpu-server:11434/v1", localModel: "qwen3.8:27b" });
    expect(commandLines(fakeMachine).some((commandLine) => commandLine.startsWith("ollama"))).toBe(false);
    expect(report.closingLine).toBe("Done. Studio runs on qwen3.8:27b at http://gpu-server:11434/v1.");
  });

  it("refuses a team server URL that is not http(s), or one without a model", async () => {
    const io = createCapturedIo(createFakeMachine());

    expect(await executeLocalSetupCommand({ baseUrl: "gpu-server:11434" , model: "x" }, io)).toBe(1);
    expect(await executeLocalSetupCommand({ baseUrl: "http://gpu-server:11434/v1" }, io)).toBe(1);
    expect(io.errorLines).toEqual([
      expect.stringContaining("--base-url must be the http(s) URL"),
      expect.stringContaining("--base-url needs --model <name>"),
    ]);
  });
});

describe("run", () => {
  it("takes a bare machine through all seven steps and names the launch command", async () => {
    const fakeMachine = createFakeMachine();
    const io = createCapturedIo(fakeMachine);

    const exitCode = await executeLocalSetupCommand({}, io);

    expect(exitCode).toBe(0);
    expect(io.confirmationQuestions).toHaveLength(1);
    expect(commandLines(fakeMachine)).toEqual(expect.arrayContaining([
      "winget install --exact --id Ollama.Ollama --accept-package-agreements --accept-source-agreements",
      "ollama pull qwen3.8:27b",
      "ollama create muggle-qwen3.8-27b -f /fake/Modelfile-1",
      "ollama launch claude --model muggle-qwen3.8-27b -- -p Reply with one short sentence confirming you can read this.",
    ]));
    expect(fakeMachine.startedProcesses).toEqual([["ollama", "serve"]]);
    expect(fakeMachine.writtenModelfiles.get("/fake/Modelfile-1")).toBe("FROM qwen3.8:27b\nPARAMETER num_ctx 65536\n");
    expect(fakeMachine.removedModelfiles).toEqual(["/fake/Modelfile-1"]);
    expect(fakeMachine.signInCount).toBe(1);
    expect(fakeMachine.appliedSelections).toEqual([{
      source: LlmSource.LocalModel,
      localBaseUrl: "http://localhost:11434/v1",
      localModel: "muggle-qwen3.8-27b",
      localRequestTimeoutMs: 300000,
    }]);
    expect(io.printedLines.at(-1)).toBe(`Done. Studio runs on muggle-qwen3.8-27b. Open Claude Code on the local model with: ${LAUNCH_COMMAND}`);
  });

  it("runs Claude Code only through ollama launch, outside the calling Claude Code session", async () => {
    const fakeMachine = createFakeMachine(inPlaceState());

    const report = await runSetup(fakeMachine);

    expect(outcomeOf(report, LocalSetupStepId.ClaudeCode)).toBe(LocalSetupStepOutcome.Done);
    expect(detailOf(report, LocalSetupStepId.ClaudeCode)).toContain("I can read this.");
    expect(fakeMachine.launchEnvironments[0].CLAUDECODE).toBeUndefined();
    expect(fakeMachine.launchEnvironments[0].ANTHROPIC_BASE_URL).toBeUndefined();
  });

  it("falls back to 32768 tokens of context when 65536 does not fit on the GPU", async () => {
    const fakeMachine = createFakeMachine({ gpuShareByContext: { 65536: 0.84, 32768: 1 } });

    const report = await runSetup(fakeMachine);

    expect(outcomeOf(report, LocalSetupStepId.Model)).toBe(LocalSetupStepOutcome.Done);
    expect(detailOf(report, LocalSetupStepId.Model)).toBe("muggle-qwen3.8-27b: 32768 tokens of context, 100% on the GPU.");
    expect(fakeMachine.writtenModelfiles.get("/fake/Modelfile-2")).toContain("PARAMETER num_ctx 32768");
  });
});

describe("speed", () => {
  it("measures the loaded tag from Ollama's own timing over 192 generated tokens", async () => {
    const fakeMachine = createFakeMachine(inPlaceState());

    const report = await runSetup(fakeMachine);

    expect(outcomeOf(report, LocalSetupStepId.Speed)).toBe(LocalSetupStepOutcome.Done);
    expect(detailOf(report, LocalSetupStepId.Speed)).toBe("muggle-qwen3.8-27b generates 220 tokens a second (at least 60 needed).");
    expect(fakeMachine.generateRequests).toEqual([
      expect.objectContaining({ model: "muggle-qwen3.8-27b", stream: false, options: { num_predict: 192 } }),
    ]);
  });

  it("stops before Studio or Claude Code use a model slower than 60 tokens a second", async () => {
    const fakeMachine = createFakeMachine({ ...inPlaceState(), llmStatus: { source: LlmSource.MuggleCredit }, tokensPerSecond: 41 });
    const io = createCapturedIo(fakeMachine);

    expect(await executeLocalSetupCommand({}, io)).toBe(1);
    expect(io.printedLines).toEqual(expect.arrayContaining([
      "  4. Speed: failed — muggle-qwen3.8-27b generates 41 tokens a second; Studio and Claude Code need at least 60. Close what else is using the GPU, or name a smaller model with --model.",
      "  6. Studio: not run — An earlier step failed.",
      "  7. Claude Code: not run — An earlier step failed.",
    ]));
    expect(fakeMachine.appliedSelections).toEqual([]);
    expect(fakeMachine.launchEnvironments).toEqual([]);
  });

  it("passes a model at exactly 60 tokens a second", async () => {
    const report = await runSetup(createFakeMachine({ ...inPlaceState(), tokensPerSecond: 60 }));

    expect(outcomeOf(report, LocalSetupStepId.Speed)).toBe(LocalSetupStepOutcome.Done);
  });

  it("measures once more when Ollama answers without timing, then fails naming how to read the rate", async () => {
    const retriedMachine = createFakeMachine({ ...inPlaceState(), untimedGenerateCount: 1 });
    const untimedMachine = createFakeMachine({ ...inPlaceState(), untimedGenerateCount: 2 });

    const retriedReport = await runSetup(retriedMachine);
    const untimedReport = await runSetup(untimedMachine);

    expect(outcomeOf(retriedReport, LocalSetupStepId.Speed)).toBe(LocalSetupStepOutcome.Done);
    expect(retriedMachine.generateRequests).toHaveLength(2);
    expect(outcomeOf(untimedReport, LocalSetupStepId.Speed)).toBe(LocalSetupStepOutcome.Failed);
    expect(detailOf(untimedReport, LocalSetupStepId.Speed)).toBe(
      "Ollama reported no generation timing for muggle-qwen3.8-27b. `ollama run muggle-qwen3.8-27b --verbose` prints its eval rate.",
    );
    expect(untimedMachine.generateRequests).toHaveLength(2);
  });
});

describe("idempotence", () => {
  it("skips every step already in place and asks nothing, proving Claude Code again", async () => {
    const fakeMachine = createFakeMachine(inPlaceState());
    const io = createCapturedIo(fakeMachine);

    const exitCode = await executeLocalSetupCommand({}, io);

    expect(exitCode).toBe(0);
    expect(io.confirmationQuestions).toEqual([]);
    expect(commandLines(fakeMachine).filter((commandLine) => !READ_ONLY_COMMAND_LINES.includes(commandLine))).toEqual([
      "ollama launch claude --model muggle-qwen3.8-27b -- -p Reply with one short sentence confirming you can read this.",
    ]);
    expect(fakeMachine.appliedSelections).toEqual([]);
    expect(fakeMachine.hostInstallCount).toBe(0);
    expect(fakeMachine.signInCount).toBe(0);
    expect(io.printedLines.filter((printedLine) => printedLine.includes(": in place —"))).toHaveLength(5);
  });

  it("changes nothing on a second run after a full first run", async () => {
    const fakeMachine = createFakeMachine();
    await runSetup(fakeMachine);
    const firstRunCommandCount = fakeMachine.commandsRun.length;

    const secondReport = await runSetup(fakeMachine);

    expect(secondReport.steps.map((stepReport) => stepReport.outcome)).toEqual([
      LocalSetupStepOutcome.Skipped,
      LocalSetupStepOutcome.Skipped,
      LocalSetupStepOutcome.Skipped,
      LocalSetupStepOutcome.Done,
      LocalSetupStepOutcome.Skipped,
      LocalSetupStepOutcome.Skipped,
      LocalSetupStepOutcome.Done,
    ]);
    const secondRunCommands = commandLines(fakeMachine).slice(firstRunCommandCount);
    expect(secondRunCommands.filter((commandLine) => !READ_ONLY_COMMAND_LINES.includes(commandLine))).toHaveLength(1);
    expect(fakeMachine.appliedSelections).toHaveLength(1);
  });

  it("finishes only the steps still missing", async () => {
    const fakeMachine = createFakeMachine({
      ...inPlaceState(),
      pendingHostIds: [HostId.Windsurf],
      llmStatus: { source: LlmSource.MuggleCredit },
    });

    const report = await runSetup(fakeMachine);

    expect(outcomeOf(report, LocalSetupStepId.Ollama)).toBe(LocalSetupStepOutcome.Skipped);
    expect(outcomeOf(report, LocalSetupStepId.Model)).toBe(LocalSetupStepOutcome.Skipped);
    expect(outcomeOf(report, LocalSetupStepId.Harness)).toBe(LocalSetupStepOutcome.Done);
    expect(outcomeOf(report, LocalSetupStepId.Studio)).toBe(LocalSetupStepOutcome.Done);
    expect(fakeMachine.signInCount).toBe(0);
    expect(commandLines(fakeMachine).some((commandLine) => /pull|create|winget/.test(commandLine))).toBe(false);
  });

  it("starts an installed Ollama that is not running, without installing it again", async () => {
    const fakeMachine = createFakeMachine({ ...inPlaceState(), isOllamaRunning: false });

    const report = await runSetup(fakeMachine);

    expect(report.plan.steps.find((plannedStep) => plannedStep.stepId === LocalSetupStepId.Ollama)?.action).toBe("Start Ollama.");
    expect(outcomeOf(report, LocalSetupStepId.Ollama)).toBe(LocalSetupStepOutcome.Done);
    expect(commandLines(fakeMachine).some((commandLine) => commandLine.startsWith("winget"))).toBe(false);
  });
});

describe("failure reports", () => {
  it("reports a failed Ollama install with the command and stops", async () => {
    const report = await runSetup(createFakeMachine({ doesInstallSucceed: false }));

    expect(outcomeOf(report, LocalSetupStepId.Ollama)).toBe(LocalSetupStepOutcome.Failed);
    expect(detailOf(report, LocalSetupStepId.Ollama)).toContain("`winget install --exact --id Ollama.Ollama");
    expect(detailOf(report, LocalSetupStepId.Ollama)).toContain("exit code 1: Installer failed with 0x80070005");
    expect(outcomeOf(report, LocalSetupStepId.Model)).toBe(LocalSetupStepOutcome.NotRun);
    expect(outcomeOf(report, LocalSetupStepId.ClaudeCode)).toBe(LocalSetupStepOutcome.NotRun);
    expect(report.isComplete).toBe(false);
    expect(report.closingLine).toContain("Stopped at Ollama.");
  });

  it("reports an Ollama that never answers after starting", async () => {
    const report = await runSetup(createFakeMachine({ isOllamaInstalled: true, doesServeStart: false }));

    expect(detailOf(report, LocalSetupStepId.Ollama)).toContain("Ollama did not answer at http://localhost:11434 within 60 s");
  });

  it("reports a failed pull", async () => {
    const report = await runSetup(createFakeMachine({ doesPullSucceed: false }));

    expect(outcomeOf(report, LocalSetupStepId.Model)).toBe(LocalSetupStepOutcome.Failed);
    expect(detailOf(report, LocalSetupStepId.Model)).toBe(
      "`ollama pull qwen3.8:27b` did not finish (exit code 1: Error: pull model manifest: file does not exist).",
    );
  });

  it("refuses to pull a model the disk cannot hold", async () => {
    const fakeMachine = createFakeMachine({ freeDiskGb: 10 });

    const report = await runSetup(fakeMachine);

    expect(detailOf(report, LocalSetupStepId.Model)).toContain("qwen3.8:27b needs 17 GB");
    expect(detailOf(report, LocalSetupStepId.Model)).toContain("has 10 GB available");
    expect(commandLines(fakeMachine).some((commandLine) => commandLine.startsWith("ollama pull"))).toBe(false);
  });

  it("stops with the reason when the model does not fit on the GPU at either context size", async () => {
    const report = await runSetup(createFakeMachine({ gpuShareByContext: { 65536: 0.7, 32768: 0.91 } }));

    expect(outcomeOf(report, LocalSetupStepId.Model)).toBe(LocalSetupStepOutcome.Failed);
    expect(detailOf(report, LocalSetupStepId.Model)).toBe(
      "muggle-qwen3.8-27b does not fit fully on the GPU even with 32768 tokens of context (91% on the GPU). Close what else is using the GPU, or name a smaller model with --model.",
    );
    expect(outcomeOf(report, LocalSetupStepId.Studio)).toBe(LocalSetupStepOutcome.NotRun);
  });

  it("reports an unfinished sign-in with why it is needed", async () => {
    const report = await runSetup(createFakeMachine({ ...inPlaceState(), isSignedIn: false, doesSignInSucceed: false }));

    expect(outcomeOf(report, LocalSetupStepId.Harness)).toBe(LocalSetupStepOutcome.Failed);
    expect(detailOf(report, LocalSetupStepId.Harness)).toContain("Sign-in to Muggle AI did not finish (authorization timed out)");
    expect(detailOf(report, LocalSetupStepId.Harness)).toContain("test cases and recorded scripts live in your Muggle account");
  });

  it("reports a model that does not accept an image, and saves no model source", async () => {
    const fakeMachine = createFakeMachine({ ...inPlaceState(), llmStatus: { source: LlmSource.MuggleCredit }, isImageAccepted: false });

    const report = await runSetup(fakeMachine);

    expect(outcomeOf(report, LocalSetupStepId.Studio)).toBe(LocalSetupStepOutcome.Failed);
    expect(detailOf(report, LocalSetupStepId.Studio)).toContain("did not accept an image (400: model does not support images)");
    expect(fakeMachine.appliedSelections).toEqual([]);
  });

  it("relays the model-source service's refusal", async () => {
    const report = await runSetup(createFakeMachine({
      ...inPlaceState(),
      llmStatus: { source: LlmSource.MuggleCredit },
      applyRefusal: "http://localhost:11434/v1 does not serve muggle-qwen3.8-27b.",
    }));

    expect(detailOf(report, LocalSetupStepId.Studio)).toBe("http://localhost:11434/v1 does not serve muggle-qwen3.8-27b.");
  });

  it("reports Claude Code giving no reply", async () => {
    const report = await runSetup(createFakeMachine({ ...inPlaceState(), claudeExitCode: 1, claudeReply: "" }));

    expect(outcomeOf(report, LocalSetupStepId.ClaudeCode)).toBe(LocalSetupStepOutcome.Failed);
    expect(detailOf(report, LocalSetupStepId.ClaudeCode)).toContain("No reply from Claude Code through muggle-qwen3.8-27b (exit code 1: Error: claude not found)");
  });

  it("exits 1 and prints each step's report when a step fails", async () => {
    const io = createCapturedIo(createFakeMachine({ doesPullSucceed: false }));

    expect(await executeLocalSetupCommand({ yes: true }, io)).toBe(1);
    expect(io.printedLines).toEqual(expect.arrayContaining([
      expect.stringMatching(/^ {2}3\. Model: failed — `ollama pull qwen3\.8:27b`/),
      "  4. Speed: not run — An earlier step failed.",
      "  5. Harness: not run — An earlier step failed.",
    ]));
  });
});

describe("confirmation", () => {
  it("refuses to change anything without a terminal or --yes", async () => {
    const fakeMachine = createFakeMachine();
    const io = createCapturedIo(fakeMachine, { isInteractive: false });

    expect(await executeLocalSetupCommand({}, io)).toBe(1);
    expect(io.errorLines[0]).toContain("pass --yes");
    expectNothingChanged(fakeMachine);
  });

  it("changes nothing when the user declines", async () => {
    const fakeMachine = createFakeMachine();
    const io = createCapturedIo(fakeMachine, { confirmationAnswer: false });

    expect(await executeLocalSetupCommand({}, io)).toBe(0);
    expect(io.printedLines.at(-1)).toBe("Nothing changed.");
    expectNothingChanged(fakeMachine);
  });

  it("prints the plan and results as one JSON document with --yes --json", async () => {
    const fakeMachine = createFakeMachine();
    const io = createCapturedIo(fakeMachine, { isInteractive: false });

    expect(await executeLocalSetupCommand({ yes: true, json: true }, io)).toBe(0);
    const printedReport = JSON.parse(io.printedLines.join("\n")) as ILocalSetupReport;
    expect(printedReport.isComplete).toBe(true);
    expect(printedReport.steps).toHaveLength(7);
  });
});
