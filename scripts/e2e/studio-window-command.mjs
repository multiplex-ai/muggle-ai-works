#!/usr/bin/env node
import { renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** Suffix of the per-run command file an E2E build of Studio reads; a wire contract with Studio's window driver. */
const STUDIO_WINDOW_COMMAND_FILE_SUFFIX = "_e2e_window_command.json";

/** Window actions an E2E build of Studio performs; the values are a wire contract with Studio's E2EWindowCommandActionEnum. */
export const StudioWindowCommandAction = Object.freeze({
  PressResume: "press_resume",
  PressStop: "press_stop",
  AnswerPanel: "answer_panel",
  CancelPanel: "cancel_panel",
  PickSavedEntry: "pick_saved_entry",
});

/**
 * Asks an E2E build of Studio to act in its window during one handover wait, as a person would: press Resume or
 * Stop run, or fill a panel's fields and press its answer, cancel or saved-entry button. A shipped Studio ignores
 * the file; only a build made with `npm run build:e2e` reads it.
 *
 * @param params.tempDir - The launcher's temp directory, where the run's handover screenshot lands.
 * @param params.runId - The launcher's run id.
 * @param params.handoverId - The wait the command is for.
 * @param params.action - One of StudioWindowCommandAction.
 * @param params.fieldValues - With answer_panel: each field's value by field name.
 * @param params.savedEntryName - With pick_saved_entry: the safe entry to pick.
 * @returns The command file's path.
 */
export function writeStudioWindowCommand({ tempDir, runId, handoverId, action, fieldValues, savedEntryName }) {
  if (!Object.values(StudioWindowCommandAction).includes(action)) {
    throw new Error(`Unknown Studio window action: ${action}`);
  }
  const commandFilePath = join(tempDir, `${runId}${STUDIO_WINDOW_COMMAND_FILE_SUFFIX}`);
  const stagingFilePath = `${commandFilePath}.${process.pid}.tmp`;
  const studioWindowCommand = {
    handoverId: handoverId,
    action: action,
    ...(fieldValues ? { fieldValues: fieldValues } : {}),
    ...(savedEntryName ? { savedEntryName: savedEntryName } : {}),
  };
  writeFileSync(stagingFilePath, JSON.stringify(studioWindowCommand), { mode: 0o600 });
  // Studio polls the file, so it must appear whole.
  renameSync(stagingFilePath, commandFilePath);
  return commandFilePath;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [tempDir, runId, handoverId, action, fieldValuesJson] = process.argv.slice(2);
  if (!tempDir || !runId || !handoverId || !action) {
    console.error("Usage: studio-window-command.mjs <tempDir> <runId> <handoverId> <action> [fieldValuesJson]");
    process.exit(2);
  }
  const commandArguments = { tempDir: tempDir, runId: runId, handoverId: handoverId, action: action };
  if (action === StudioWindowCommandAction.PickSavedEntry) commandArguments.savedEntryName = fieldValuesJson;
  else if (fieldValuesJson) commandArguments.fieldValues = JSON.parse(fieldValuesJson);
  console.log(writeStudioWindowCommand(commandArguments));
}
