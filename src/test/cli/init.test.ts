import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const onboardingMocks = vi.hoisted(() => ({
  applyOnboardingAnswers: vi.fn(() => ({ isCompleted: true, preferences: { autoLogin: "always" } })),
  needsOnboarding: vi.fn(() => true),
  applyLlmSourceSelectionWithEndpointCheck: vi.fn(async () => ({ source: "muggle-credit" })),
  resolveLlmSourceStatus: vi.fn(() => ({ source: "muggle-credit" })),
}));

const readlineMocks = vi.hoisted(() => ({
  answers: [] as string[],
  question: vi.fn(),
  close: vi.fn(),
}));

vi.mock("../../../packages/mcps/src/index.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../packages/mcps/src/index.js")>();
  return {
    ...actual,
    applyOnboardingAnswers: onboardingMocks.applyOnboardingAnswers,
    needsOnboarding: onboardingMocks.needsOnboarding,
    applyLlmSourceSelectionWithEndpointCheck: onboardingMocks.applyLlmSourceSelectionWithEndpointCheck,
    resolveLlmSourceStatus: onboardingMocks.resolveLlmSourceStatus,
    buildLlmSourcePlan: () => ({
      header: actual.LLM_SOURCE_HEADER,
      prompt: actual.LLM_SOURCE_PROMPT,
      scopeNote: actual.LLM_SOURCE_SCOPE_NOTE,
      options: [...actual.LLM_SOURCE_OPTIONS],
      current: onboardingMocks.resolveLlmSourceStatus(),
    }),
  };
});

const watchServiceMocks = vi.hoisted(() => ({
  applyWatchServiceChoice: vi.fn(() => ({ outcome: "not-requested", detail: "" })),
  createDefaultWatchServiceInstallDeps: vi.fn(() => ({ platform: "win32" })),
}));

// The real service would query, and could re-register, this machine's scheduled task.
vi.mock("../../watch/install-service.js", () => watchServiceMocks);

const iosStepMocks = vi.hoisted(() => ({
  buildIosSetupOffer: vi.fn(async () => ({ availability: "unavailable", lines: ["Not on this machine."] })),
  runIosStep: vi.fn(async () => undefined),
}));

// The real step reads this machine's Xcode and simulators.
vi.mock("../../cli/init/ios-step.js", () => iosStepMocks);

vi.mock("node:readline/promises", () => ({
  createInterface: () => ({
    question: readlineMocks.question,
    close: readlineMocks.close,
  }),
}));

const { initCommand } = await import("../../cli/init/init-command.js");

let tempDir: string;
let logLines: string[];
let errorLines: string[];

function answersFile(contents: unknown): string {
  const filePath = path.join(tempDir, "answers.json");
  fs.writeFileSync(filePath, JSON.stringify(contents), "utf-8");
  return filePath;
}

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-init-"));
  logLines = [];
  errorLines = [];
  vi.spyOn(console, "log").mockImplementation((line?: unknown) => {
    logLines.push(String(line ?? ""));
  });
  vi.spyOn(console, "error").mockImplementation((line?: unknown) => {
    errorLines.push(String(line ?? ""));
  });
  readlineMocks.answers = [];
  readlineMocks.question.mockImplementation(() =>
    Promise.resolve(readlineMocks.answers.shift() ?? ""),
  );
  iosStepMocks.runIosStep.mockClear();
  onboardingMocks.applyOnboardingAnswers.mockClear();
  onboardingMocks.applyLlmSourceSelectionWithEndpointCheck.mockClear();
  process.exitCode = undefined;
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

describe("muggle init --json", () => {
  it("emits a renderable plan", async () => {
    await initCommand({ json: true });

    const plan = JSON.parse(logLines.join("\n")) as {
      primerHeadline: string;
      primerBullets: string[];
      blanketOptions: unknown[];
      groups: unknown[];
      iosSetup: { availability: string };
    };

    expect(plan.primerHeadline).toContain("real browser");
    expect(plan.primerBullets.length).toBeGreaterThan(0);
    expect(plan.blanketOptions).toHaveLength(4);
    expect(plan.groups.length).toBeGreaterThan(0);
    expect(plan.iosSetup.availability).toBe("unavailable");
    expect(onboardingMocks.applyOnboardingAnswers).not.toHaveBeenCalled();
  });
});

describe("muggle init --apply", () => {
  it("acts on the saved Muggle Watch preference, reporting only what it did", async () => {
    await initCommand({ apply: answersFile({ blanket: "accept-defaults" }) });
    expect(watchServiceMocks.applyWatchServiceChoice).toHaveBeenCalledWith(
      expect.any(String),
      { platform: "win32" },
      true,
    );
    expect(logLines.some((line) => line.startsWith("Muggle Watch"))).toBe(false);

    watchServiceMocks.applyWatchServiceChoice.mockReturnValueOnce({ outcome: "installed", detail: "task MuggleWatch registered" });
    await initCommand({ apply: answersFile({ blanket: "accept-defaults" }) });
    expect(logLines).toContain("Muggle Watch installed: task MuggleWatch registered");
  });

  it("applies answers from a file", async () => {
    await initCommand({ apply: answersFile({ blanket: "accept-defaults" }) });

    expect(onboardingMocks.applyOnboardingAnswers).toHaveBeenCalledWith(
      expect.objectContaining({ blanket: "accept-defaults" }),
    );
    expect(logLines.join("\n")).toContain("Preferences saved.");
    expect(process.exitCode).toBeUndefined();
    expect(iosStepMocks.runIosStep).not.toHaveBeenCalled();
  });

  it("rejects an unknown disposition", async () => {
    await initCommand({ apply: answersFile({ blanket: "whatever" }) });

    expect(onboardingMocks.applyOnboardingAnswers).not.toHaveBeenCalled();
    expect(errorLines.join("\n")).toContain("blanket");
    expect(process.exitCode).toBe(1);
  });

  it("rejects an unknown preference key", async () => {
    await initCommand({
      apply: answersFile({ blanket: "customize", selectedToggleKeys: ["notAKey"] }),
    });

    expect(onboardingMocks.applyOnboardingAnswers).not.toHaveBeenCalled();
    expect(errorLines.join("\n")).toContain("notAKey");
    expect(process.exitCode).toBe(1);
  });

  it("reports a skip that will be offered again", async () => {
    onboardingMocks.applyOnboardingAnswers.mockReturnValueOnce({
      isCompleted: false,
      preferences: {},
      skip: { offerCount: 1, isRetired: false },
    } as never);

    await initCommand({ apply: answersFile({ blanket: "skip" }) });

    expect(logLines.join("\n")).toContain("offer this again");
  });

  it("reports a skip that retired the walkthrough", async () => {
    onboardingMocks.applyOnboardingAnswers.mockReturnValueOnce({
      isCompleted: true,
      preferences: {},
      skip: { offerCount: 3, isRetired: true },
    } as never);

    await initCommand({ apply: answersFile({ blanket: "skip" }) });

    expect(logLines.join("\n")).toContain("will not ask again");
  });
});

describe("muggle init without a terminal", () => {
  it("refuses rather than hanging on stdin", async () => {
    const original = process.stdin.isTTY;
    Object.defineProperty(process.stdin, "isTTY", { value: false, configurable: true });

    await initCommand({});

    expect(errorLines.join("\n")).toContain("--json");
    expect(process.exitCode).toBe(1);
    expect(onboardingMocks.applyOnboardingAnswers).not.toHaveBeenCalled();

    Object.defineProperty(process.stdin, "isTTY", { value: original, configurable: true });
  });
});

describe("muggle init interactive walkthrough", () => {
  const originalIsTTY = process.stdin.isTTY;

  beforeEach(() => {
    Object.defineProperty(process.stdin, "isTTY", { value: true, configurable: true });
  });

  afterEach(() => {
    Object.defineProperty(process.stdin, "isTTY", { value: originalIsTTY, configurable: true });
  });

  it("shows the primer before asking anything", async () => {
    await initCommand({});

    expect(logLines.join("\n")).toContain("real browser");
  });

  it("accepts the recommended defaults on a bare Enter", async () => {
    await initCommand({});

    expect(onboardingMocks.applyOnboardingAnswers).toHaveBeenCalledWith({
      blanket: "accept-defaults",
    });
    expect(iosStepMocks.runIosStep).toHaveBeenCalledTimes(1);
  });

  it("records the picked blanket disposition", async () => {
    readlineMocks.answers = ["2"];

    await initCommand({});

    expect(onboardingMocks.applyOnboardingAnswers).toHaveBeenCalledWith({
      blanket: "ask-everything",
    });
  });

  it("re-asks until the answer is in range", async () => {
    readlineMocks.answers = ["99", "abc", "2"];

    await initCommand({});

    expect(onboardingMocks.applyOnboardingAnswers).toHaveBeenCalledWith({
      blanket: "ask-everything",
    });
  });

  it("walks the groups and reports selections when customizing", async () => {
    readlineMocks.answers = ["3"];

    await initCommand({});

    const answers = onboardingMocks.applyOnboardingAnswers.mock.calls[0][0] as {
      blanket: string;
      selectedToggleKeys: string[];
      choices: Record<string, string>;
    };

    expect(answers.blanket).toBe("customize");
    expect(answers.selectedToggleKeys).toContain("autoLogin");
    expect(answers.selectedToggleKeys).not.toContain("verboseOutput");
    expect(answers.choices.defaultExecutionMode).toBe("local");
    expect(answers.choices.watcherLifetime).toBe("7d");
    expect(answers.choices.maxCatchUpRebases).toBe("20");
  });

  it("flips the toggles the user names", async () => {
    readlineMocks.answers = ["3", "1,4"];

    await initCommand({});

    const answers = onboardingMocks.applyOnboardingAnswers.mock.calls[0][0] as {
      selectedToggleKeys: string[];
    };

    expect(answers.selectedToggleKeys).not.toContain("autoLogin");
    expect(answers.selectedToggleKeys).toContain("verboseOutput");
  });

  it("ignores out-of-range toggle numbers", async () => {
    readlineMocks.answers = ["3", "99, 0, abc"];

    await initCommand({});

    const answers = onboardingMocks.applyOnboardingAnswers.mock.calls[0][0] as {
      selectedToggleKeys: string[];
    };

    expect(answers.selectedToggleKeys).toContain("autoLogin");
  });

  it("notes when setup has already been done", async () => {
    onboardingMocks.needsOnboarding.mockReturnValueOnce(false);

    await initCommand({});

    expect(logLines.join("\n")).toContain("already set up");
  });

  it("asks for the LLM source after the preferences and keeps it on Enter", async () => {
    await initCommand({});

    const output = logLines.join("\n");
    expect(output.indexOf("Preferences saved.")).toBeLessThan(output.indexOf("- LLM source -"));
    expect(output).toContain("Kept. LLM source: Muggle AI credit");
    expect(onboardingMocks.applyLlmSourceSelectionWithEndpointCheck).not.toHaveBeenCalled();
  });

  it("saves a local model picked during setup", async () => {
    readlineMocks.answers = ["", "3", "", "qwen2.5vl", ""];

    await initCommand({});

    expect(onboardingMocks.applyLlmSourceSelectionWithEndpointCheck).toHaveBeenCalledWith({
      source: "local-model",
      localBaseUrl: "http://localhost:11434/v1",
      localModel: "qwen2.5vl",
      apiKey: undefined,
    });
  });

  it("keeps the current source and finishes setup when Claude Code is refused", async () => {
    onboardingMocks.applyLlmSourceSelectionWithEndpointCheck.mockImplementationOnce(() => {
      throw new Error("Claude Code is not installed: no working `claude` executable is on the PATH.");
    });
    readlineMocks.answers = ["", "4"];

    await initCommand({});

    const output = logLines.join("\n");
    expect(onboardingMocks.applyLlmSourceSelectionWithEndpointCheck).toHaveBeenCalledWith({ source: "claude-code" });
    expect(output).toContain("Claude Code is not installed");
    expect(output).toContain("Kept. LLM source: Muggle AI credit");
    expect(process.exitCode).toBeUndefined();
  });

  it("does not ask for the LLM source when setup is skipped", async () => {
    onboardingMocks.applyOnboardingAnswers.mockReturnValueOnce({
      isCompleted: false,
      preferences: {},
      skip: { offerCount: 1, isRetired: false },
    } as never);
    readlineMocks.answers = ["4"];

    await initCommand({});

    expect(logLines.join("\n")).not.toContain("- LLM source -");
    expect(iosStepMocks.runIosStep).not.toHaveBeenCalled();
  });
});
