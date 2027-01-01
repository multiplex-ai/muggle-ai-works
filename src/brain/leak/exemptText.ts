import { readdirSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { SLOT_STATE_FILE_NAME } from "../../guardrails/constants.js";
import { isInsideWorkingTree, slotWorkingTrees } from "../../guardrails/muggleSlotActivity.js";
import { MUGGLE_DO_SESSIONS_PATH_SEGMENTS } from "../../pr-watch/constants.js";
import { readSlotText } from "../../pr-watch/slotFiles.js";
import { BRAIN_LINE } from "../approval/constants.js";
import { RELIED_ON_LINE, REQUIREMENTS_FILE_NAME } from "./constants.js";

const defaultSessionsPath = (): string => join(homedir(), ...MUGGLE_DO_SESSIONS_PATH_SEGMENTS);

function listSlotsIn(cwd: string, sessionsPath: string): string[] {
  let slots: string[];
  try {
    slots = readdirSync(sessionsPath);
  } catch {
    return [];
  }
  return slots
    .map((slot) => join(sessionsPath, slot))
    .filter((slotPath) => isInsideWorkingTree(cwd, slotWorkingTrees(readSlotText(join(slotPath, SLOT_STATE_FILE_NAME)))));
}

/** The brain location a slot working in this directory recorded, which its repository may name only in prose. */
export function readRecordedPlace(cwd: string, sessionsPath: string = defaultSessionsPath()): string | undefined {
  return listSlotsIn(cwd, sessionsPath)
    .map((slotPath) => BRAIN_LINE.exec(readSlotText(join(slotPath, SLOT_STATE_FILE_NAME)))?.[1])
    .find((place) => place !== undefined);
}

/** The user's own request wording, from the slots working in this directory; empty when there is none. */
export function readRequestWording(cwd: string, sessionsPath: string = defaultSessionsPath()): string {
  return listSlotsIn(cwd, sessionsPath)
    .map((slotPath) => readSlotText(join(slotPath, REQUIREMENTS_FILE_NAME)).split(RELIED_ON_LINE)[0])
    .join("\n\n");
}
