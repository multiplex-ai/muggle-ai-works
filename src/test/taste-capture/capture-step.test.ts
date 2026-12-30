import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "fs";
import { hostname, tmpdir } from "os";
import { join } from "path";
import { writePreferences } from "../../../packages/mcps/src/shared/preferences-service.js";
import { PreferenceKey, PreferenceValue } from "../../../packages/mcps/src/shared/preferences-types.js";
import { appendTasteSignal, listTasteSignals } from "../../../packages/mcps/src/shared/taste-profile/taste-signal-journal.js";
import { TasteSignalKind } from "../../../packages/mcps/src/shared/taste-profile/types.js";
import { resolveCapturePaths } from "../../taste-capture/capture-paths.js";
import { readCaptureState } from "../../taste-capture/capture-state.js";
import { runCaptureStep } from "../../taste-capture/capture-step.js";
import type { CaptureDeps, CaptureState, ChoiceExtractionRequest, ModelCallLedger } from "../../taste-capture/types.js";
import { agentEntry, toTranscript, typedEntry } from "./fixtures.js";

const MINUTE_MS = 60_000;
const OPT_IN_MS = Date.parse("2026-12-01T09:00:00.000Z");

let rootDirectory: string;
let dataDir: string;
let projectsDir: string;
let clockMs: number;
let preference: PreferenceValue;

const extractChoices = vi.fn<CaptureDeps["extractChoices"]>();

function echoChoices(request: ChoiceExtractionRequest): unknown[] {
  return request.turns.map((turn, index) => ({
    turnIndex: index,
    quote: turn.said,
    polarity: "Rejected",
    subject: "Writing",
    discipline: "WebUi",
    decided: "Rejected it",
  }));
}

function buildDeps(overrides: Partial<CaptureDeps> = {}): CaptureDeps {
  return {
    dataDir: dataDir,
    claudeProjectsDir: projectsDir,
    readCapturePreference: () => preference,
    isUsageNearLimit: () => false,
    extractChoices: extractChoices,
    resolveProjectId: () => "project-1",
    nowMs: () => clockMs,
    ...overrides,
  };
}

function at(minutesAfterOptIn: number): string {
  return new Date(OPT_IN_MS + minutesAfterOptIn * MINUTE_MS).toISOString();
}

function writeTranscript(projectName: string, sessionName: string, entries: Record<string, unknown>[]): string {
  const projectDirectory = join(projectsDir, projectName);
  mkdirSync(projectDirectory, { recursive: true });
  const transcriptPath = join(projectDirectory, `${sessionName}.jsonl`);
  appendFileSync(transcriptPath, toTranscript(entries));
  utimesSync(transcriptPath, new Date(clockMs), new Date(clockMs));
  return transcriptPath;
}

function readState(): CaptureState {
  return JSON.parse(readFileSync(resolveCapturePaths(dataDir).statePath, "utf-8")) as CaptureState;
}

function spentModelCalls(): number {
  return (JSON.parse(readFileSync(resolveCapturePaths(dataDir).modelCallLedgerPath, "utf-8")) as ModelCallLedger).modelCallCount;
}

function capturedTexts(): string[] {
  return listTasteSignals({ kind: TasteSignalKind.ChatChoice }, dataDir).map((signal) => signal.text);
}

function optIn(): void {
  clockMs = OPT_IN_MS;
  runCaptureStep(buildDeps());
}

beforeEach(() => {
  rootDirectory = mkdtempSync(join(tmpdir(), "capture-step-"));
  dataDir = join(rootDirectory, "muggle");
  projectsDir = join(rootDirectory, "projects");
  mkdirSync(projectsDir, { recursive: true });
  clockMs = OPT_IN_MS;
  preference = PreferenceValue.Always;
  extractChoices.mockReset();
  extractChoices.mockImplementation(echoChoices);
});

afterEach(() => {
  rmSync(rootDirectory, { recursive: true, force: true });
});

describe("runCaptureStep: opt-in", () => {
  it.each([PreferenceValue.Ask, PreferenceValue.Never])("reads and creates nothing under %s", (value) => {
    preference = value;
    writeTranscript("app", "s1", [typedEntry("no drafts", at(1))]);
    clockMs = OPT_IN_MS + 60 * MINUTE_MS;

    runCaptureStep(buildDeps());

    expect(existsSync(dataDir)).toBe(false);
    expect(extractChoices).not.toHaveBeenCalled();
  });

  it("only records the opt-in time on the first run and never captures anything earlier", () => {
    writeTranscript("app", "s1", [typedEntry("said before opting in", at(-30))]);
    optIn();

    expect(readState()).toMatchObject({ captureSince: at(0), transcripts: {} });
    expect(extractChoices).not.toHaveBeenCalled();

    writeTranscript("app", "s1", [typedEntry("said after", at(1))]);
    clockMs = OPT_IN_MS + 20 * MINUTE_MS;
    runCaptureStep(buildDeps());

    expect(capturedTexts()).toEqual(["said after"]);
  });

  it("stamps the state's root on every write and a position only when its offset moves", () => {
    optIn();
    expect(readState()).toMatchObject({ createdAt: at(0), updatedAt: at(0) });

    const transcriptPath = writeTranscript("app", "s1", [typedEntry("no drafts", at(1))]);
    clockMs = OPT_IN_MS + 20 * MINUTE_MS;
    runCaptureStep(buildDeps());

    expect(readState()).toMatchObject({ createdAt: at(0), updatedAt: at(20) });
    expect(readState().transcripts[transcriptPath].updatedAt).toBe(at(20));
    const ledger = JSON.parse(readFileSync(resolveCapturePaths(dataDir).modelCallLedgerPath, "utf-8")) as ModelCallLedger;
    expect(ledger).toMatchObject({ createdAt: at(20), updatedAt: at(20) });

    clockMs = OPT_IN_MS + 40 * MINUTE_MS;
    runCaptureStep(buildDeps());
    expect(readState().transcripts[transcriptPath].updatedAt).toBe(at(20));
  });

  it("reads a state saved before states carried times with its opt-in as its creation time", () => {
    const statePath = resolveCapturePaths(dataDir).statePath;
    mkdirSync(join(dataDir, "taste", "capture"), { recursive: true });
    writeFileSync(statePath, JSON.stringify({ captureSince: at(0), transcripts: {} }));
    utimesSync(statePath, new Date(OPT_IN_MS + 5 * MINUTE_MS), new Date(OPT_IN_MS + 5 * MINUTE_MS));

    expect(readCaptureState(statePath)).toMatchObject({ createdAt: at(0), updatedAt: at(5) });
  });

  it("forgets the opt-in time and positions once capture is turned off, keeping the day's call count", () => {
    optIn();
    writeTranscript("app", "s1", [typedEntry("no drafts", at(1))]);
    clockMs = OPT_IN_MS + 20 * MINUTE_MS;
    runCaptureStep(buildDeps());

    preference = PreferenceValue.Never;
    runCaptureStep(buildDeps());

    expect(readState()).not.toHaveProperty("captureSince");
    expect(readState().transcripts).toEqual({});
    expect(spentModelCalls()).toBe(1);
  });
});

describe("runCaptureStep: capture", () => {
  it("writes a settled choice with the message's own time, its project and no text in the state", () => {
    optIn();
    writeTranscript("app", "s1", [agentEntry("I opened a draft PR.", at(1)), typedEntry("no fucking drafts", at(2))]);
    clockMs = OPT_IN_MS + 20 * MINUTE_MS;

    runCaptureStep(buildDeps());

    expect(listTasteSignals({}, dataDir)).toEqual([
      {
        id: expect.stringMatching(/^ts_[0-9a-f]{12}$/),
        kind: "ChatChoice",
        text: "no fucking drafts",
        polarity: "Rejected",
        subject: "Writing",
        decided: "Rejected it",
        rejectedSample: "I opened a draft PR.",
        discipline: "WebUi",
        projectId: "project-1",
        sourceRef: "claude-code chat",
        recordedAt: at(2),
        journaledAt: expect.any(String),
      },
    ]);
    expect(readState().lastCaptureAt).toBe(at(20));
    expect(JSON.stringify(readState())).not.toContain("drafts");
  });

  it("waits for the session to go quiet, then captures once", () => {
    optIn();
    writeTranscript("app", "s1", [typedEntry("no drafts", at(1))]);
    clockMs = OPT_IN_MS + 5 * MINUTE_MS;
    runCaptureStep(buildDeps());
    expect(extractChoices).not.toHaveBeenCalled();

    clockMs = OPT_IN_MS + 12 * MINUTE_MS;
    runCaptureStep(buildDeps());
    runCaptureStep(buildDeps());

    expect(extractChoices).toHaveBeenCalledTimes(1);
    expect(capturedTexts()).toEqual(["no drafts"]);
  });

  it("calls the model from the run directory and skips that directory's own transcripts", () => {
    optIn();
    const runDir = resolveCapturePaths(dataDir).runDir;
    writeTranscript(runDir.replace(/[^a-zA-Z0-9]/g, "-"), "own", [typedEntry("capture talking to itself", at(1))]);
    writeTranscript("app", "s1", [typedEntry("no drafts", at(1))]);
    clockMs = OPT_IN_MS + 20 * MINUTE_MS;

    runCaptureStep(buildDeps());

    expect(extractChoices).toHaveBeenCalledTimes(1);
    expect(extractChoices.mock.calls[0][0].runDir).toBe(runDir);
    expect(capturedTexts()).toEqual(["no drafts"]);
  });

  it("ignores subagent transcripts", () => {
    optIn();
    writeTranscript(join("app", "s1", "subagents"), "agent-1", [typedEntry("subagent prompt", at(1))]);
    clockMs = OPT_IN_MS + 20 * MINUTE_MS;

    runCaptureStep(buildDeps());

    expect(extractChoices).not.toHaveBeenCalled();
  });

  it("captures the other sessions when one transcript cannot be read", () => {
    optIn();
    const brokenPath = writeTranscript("app", "broken", [typedEntry("unreadable", at(1))]);
    writeTranscript("app", "s1", [typedEntry("no drafts", at(1))]);
    clockMs = OPT_IN_MS + 20 * MINUTE_MS;
    const state = readState();
    writeFileSync(
      resolveCapturePaths(dataDir).statePath,
      JSON.stringify({ ...state, transcripts: { [brokenPath]: { offsetBytes: -1 } } }),
    );

    runCaptureStep(buildDeps());

    expect(capturedTexts()).toEqual(["no drafts"]);
  });

  it("keeps the position and counts the call when the model call fails", () => {
    optIn();
    writeTranscript("app", "s1", [typedEntry("no drafts", at(1))]);
    clockMs = OPT_IN_MS + 20 * MINUTE_MS;
    extractChoices.mockReturnValueOnce(undefined);

    runCaptureStep(buildDeps());

    expect(spentModelCalls()).toBe(1);
    expect(capturedTexts()).toEqual([]);

    runCaptureStep(buildDeps());

    expect(capturedTexts()).toEqual(["no drafts"]);
  });

  it("writes nothing when capture is turned off while the model is reading", () => {
    optIn();
    writeTranscript("app", "s1", [typedEntry("no drafts", at(1))]);
    clockMs = OPT_IN_MS + 20 * MINUTE_MS;
    extractChoices.mockImplementation((request) => {
      preference = PreferenceValue.Never;
      return echoChoices(request);
    });

    runCaptureStep(buildDeps());

    expect(capturedTexts()).toEqual([]);
  });

  function setPreferenceThroughWriter(value: PreferenceValue): void {
    preference = value;
    writePreferences({ [PreferenceKey.TasteChatCapture]: value }, dataDir);
  }

  it("never reads a period capture was off, even when no tick ran during it", () => {
    optIn();
    setPreferenceThroughWriter(PreferenceValue.Never);
    writeTranscript("app", "s1", [typedEntry("said while off", at(5))]);
    clockMs = OPT_IN_MS + 10 * MINUTE_MS;
    setPreferenceThroughWriter(PreferenceValue.Always);
    runCaptureStep(buildDeps());
    clockMs = OPT_IN_MS + 30 * MINUTE_MS;
    runCaptureStep(buildDeps());

    expect(readState().captureSince).toBe(at(10));
    expect(extractChoices).not.toHaveBeenCalled();
  });

  it("does not bring the old opt-in back when capture goes off and on while the model reads", () => {
    optIn();
    writeTranscript("app", "s1", [typedEntry("no drafts", at(1))]);
    clockMs = OPT_IN_MS + 20 * MINUTE_MS;
    extractChoices.mockImplementationOnce((request) => {
      setPreferenceThroughWriter(PreferenceValue.Never);
      setPreferenceThroughWriter(PreferenceValue.Always);
      return echoChoices(request);
    });

    runCaptureStep(buildDeps());

    expect(capturedTexts()).toEqual([]);
    expect(existsSync(resolveCapturePaths(dataDir).statePath)).toBe(false);
  });

  it("does not run while another tick holds the lock", () => {
    optIn();
    writeTranscript("app", "s1", [typedEntry("no drafts", at(1))]);
    clockMs = OPT_IN_MS + 20 * MINUTE_MS;
    writeFileSync(resolveCapturePaths(dataDir).lockPath, JSON.stringify({ pid: process.pid, host: hostname() }));

    runCaptureStep(buildDeps());

    expect(extractChoices).not.toHaveBeenCalled();
  });

  it("leaves the journal's other signals alone", () => {
    appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "kept" }, dataDir);
    optIn();

    expect(listTasteSignals({}, dataDir)).toHaveLength(1);
  });
});

describe("runCaptureStep: a failing batch", () => {
  function settleOneSession(text: string): string {
    optIn();
    const transcriptPath = writeTranscript("app", "s1", [typedEntry(text, at(1))]);
    clockMs = OPT_IN_MS + 20 * MINUTE_MS;
    return transcriptPath;
  }

  function runTicks(tickCount: number): void {
    for (let tick = 0; tick < tickCount; tick += 1) runCaptureStep(buildDeps());
  }

  it("is skipped after three failed calls, and what follows is captured", () => {
    const transcriptPath = settleOneSession("poison words");
    extractChoices.mockReturnValue(undefined);

    runTicks(2);
    expect(readState().transcripts[transcriptPath]).toEqual({
      offsetBytes: 0,
      failedBatch: { startOffset: 0, failureCount: 2 },
    });
    expect(JSON.stringify(readState())).not.toContain("poison words");

    runTicks(4);
    expect(extractChoices).toHaveBeenCalledTimes(3);
    expect(readState().transcripts[transcriptPath]).not.toHaveProperty("failedBatch");

    extractChoices.mockImplementation(echoChoices);
    writeTranscript("app", "s1", [typedEntry("no drafts", at(21))]);
    clockMs = OPT_IN_MS + 40 * MINUTE_MS;
    runTicks(1);

    expect(capturedTexts()).toEqual(["no drafts"]);
  });

  it("starts its count again after a success", () => {
    const transcriptPath = settleOneSession("first");
    extractChoices.mockReturnValueOnce(undefined).mockReturnValueOnce(undefined);
    runTicks(3);
    expect(capturedTexts()).toEqual(["first"]);
    expect(readState().transcripts[transcriptPath]).not.toHaveProperty("failedBatch");

    writeTranscript("app", "s1", [typedEntry("second", at(21))]);
    clockMs = OPT_IN_MS + 40 * MINUTE_MS;
    extractChoices.mockReturnValueOnce(undefined).mockReturnValueOnce(undefined);
    runTicks(3);

    expect(capturedTexts()).toEqual(["first", "second"]);
  });

  it("keeps its count while the session is busy again", () => {
    settleOneSession("poison words");
    extractChoices.mockReturnValue(undefined);
    runTicks(2);

    writeTranscript("app", "s1", [typedEntry("one more", at(19))]);
    runTicks(1);
    expect(extractChoices).toHaveBeenCalledTimes(2);

    clockMs = OPT_IN_MS + 40 * MINUTE_MS;
    runTicks(3);

    expect(extractChoices).toHaveBeenCalledTimes(3);
  });
});

describe("runCaptureStep: limits", () => {
  function writeSettledSessions(sessionCount: number): void {
    for (let index = 0; index < sessionCount; index += 1) {
      writeTranscript("app", `s${index}`, [typedEntry(`no ${index}`, at(1))]);
    }
    clockMs = OPT_IN_MS + 20 * MINUTE_MS;
  }

  it("makes at most three model calls in a tick and picks the rest up later", () => {
    optIn();
    writeSettledSessions(5);

    runCaptureStep(buildDeps());
    expect(extractChoices).toHaveBeenCalledTimes(3);

    runCaptureStep(buildDeps());
    expect(extractChoices).toHaveBeenCalledTimes(5);
    expect(capturedTexts()).toHaveLength(5);
  });

  it("stops at twenty-four calls a day and starts again the next day", () => {
    optIn();
    writeSettledSessions(30);

    for (let tick = 0; tick < 10; tick += 1) runCaptureStep(buildDeps());
    expect(extractChoices).toHaveBeenCalledTimes(24);

    clockMs += 24 * 60 * MINUTE_MS;
    runCaptureStep(buildDeps());
    expect(extractChoices).toHaveBeenCalledTimes(27);
  });

  it("waits while the account is near a usage limit", () => {
    optIn();
    writeSettledSessions(1);

    runCaptureStep(buildDeps({ isUsageNearLimit: () => true }));

    expect(extractChoices).not.toHaveBeenCalled();
  });

  it("starts no call once the step's time is nearly spent", () => {
    optIn();
    writeSettledSessions(3);
    extractChoices.mockImplementation((request) => {
      clockMs += 110_000;
      return echoChoices(request);
    });

    runCaptureStep(buildDeps());

    expect(extractChoices).toHaveBeenCalledTimes(1);
  });

  it("gives a call no more time than the step has left", () => {
    optIn();
    writeSettledSessions(2);
    extractChoices.mockImplementation((request) => {
      clockMs += 60_000;
      return echoChoices(request);
    });

    runCaptureStep(buildDeps());

    expect(extractChoices.mock.calls.map((call) => call[0].timeoutMs)).toEqual([90_000, 60_000]);
  });
});
