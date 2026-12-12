import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { StudioWindowCommandAction, writeStudioWindowCommand } from "../../../../scripts/e2e/studio-window-command.mjs";

let tempDir: string;

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), "studio-window-command-"));
});

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

describe("writeStudioWindowCommand", () => {
  it("writes the run's command file whole, naming the wait, the action and the panel's field values", () => {
    const commandFilePath = writeStudioWindowCommand({
      tempDir: tempDir,
      runId: "run-1",
      handoverId: "handover-1",
      action: StudioWindowCommandAction.AnswerPanel,
      fieldValues: { answer: "482913" },
    });
    expect(commandFilePath).toBe(join(tempDir, "run-1_e2e_window_command.json"));
    expect(JSON.parse(readFileSync(commandFilePath, "utf8"))).toEqual({
      handoverId: "handover-1",
      action: "answer_panel",
      fieldValues: { answer: "482913" },
    });
    expect(readdirSync(tempDir)).toEqual(["run-1_e2e_window_command.json"]);
  });

  it("refuses an action Studio's window driver does not know", () => {
    expect(() =>
      writeStudioWindowCommand({ tempDir: tempDir, runId: "run-1", handoverId: "handover-1", action: "type_anything" }),
    ).toThrow("Unknown Studio window action");
  });
});
