import { randomUUID } from "crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { SLOT_STATE_FILE_NAME } from "../../guardrails/constants.js";
import { slotWorkingTrees } from "../../guardrails/muggleSlotActivity.js";
import { replaceFileSync } from "../../guardrails/store/atomicReplace.js";
import { readJsonRecord, readSlotText } from "../../pr-watch/slotFiles.js";
import { resolveBrain } from "../setting/resolveBrain.js";
import type { BrainResolution } from "../setting/types.js";
import {
  APPROVAL_RECORD_FILE_NAME,
  APPROVED_IN_BRAIN_VALUE,
  BRAIN_LINE,
  DESIGN_LINE,
  PENDING_IN_BRAIN_VALUE,
  REJECTED_VALUE,
} from "./constants.js";
import { ApprovalError } from "./errors.js";
import { ApprovalProblem, DesignStage, type ApprovalDeps, type ApprovalRecord, type FiledDesign, type SlotPlace } from "./types.js";

/** Replaces a slot file in one step. */
export function writeSlotText(filePath: string, text: string): void {
  const stagingPath = `${filePath}.${randomUUID()}.tmp`;
  try {
    writeFileSync(stagingPath, text, { mode: 0o600 });
    replaceFileSync(stagingPath, filePath);
  } finally {
    rmSync(stagingPath, { force: true });
  }
}

const statePath = (slotPath: string): string => join(slotPath, SLOT_STATE_FILE_NAME);

function toFiledDesign(candidate: unknown): FiledDesign | undefined {
  const fields = (candidate ?? {}) as Record<string, unknown>;
  const { location, path, bodyHash, submissionId, hasUnseenEdits } = fields;
  if (typeof location !== "string" || typeof path !== "string" || typeof bodyHash !== "string") return undefined;
  return {
    location: location,
    path: path,
    bodyHash: bodyHash,
    ...(typeof submissionId === "string" ? { submissionId: submissionId } : {}),
    ...(hasUnseenEdits === true ? { hasUnseenEdits: true } : {}),
  };
}

/** What the slot remembers about its design; undefined when it never submitted one. */
export function readApprovalRecord(slotPath: string): ApprovalRecord | undefined {
  const fields = readJsonRecord(join(slotPath, APPROVAL_RECORD_FILE_NAME));
  if (typeof fields.slotId !== "string" || fields.slotId === "") return undefined;
  const filed = toFiledDesign(fields.filed);
  return { slotId: fields.slotId, ...(filed ? { filed: filed } : {}) };
}

/** Saves what the slot remembers about its design. */
export function writeApprovalRecord(slotPath: string, record: ApprovalRecord): void {
  writeSlotText(join(slotPath, APPROVAL_RECORD_FILE_NAME), `${JSON.stringify(record, null, 2)}\n`);
}

// The last line wins, as it does for the slot's other recorded answers.
const findDesignLine = (lines: string[]): number => lines.map((line) => DESIGN_LINE.test(line)).lastIndexOf(true);

/** The value of the slot's `Design:` line; undefined when there is none. */
export function readDesignValue(slotPath: string): string | undefined {
  const lines = readSlotText(statePath(slotPath)).split(/\r?\n/);
  return DESIGN_LINE.exec(lines[findDesignLine(lines)] ?? "")?.[2];
}

/** What the slot's `Design:` line says. */
export function readDesignStage(slotPath: string): DesignStage {
  const value = readDesignValue(slotPath);
  if (value === undefined) return DesignStage.Unrecorded;
  if (value.startsWith(PENDING_IN_BRAIN_VALUE)) return DesignStage.PendingInBrain;
  if (value.startsWith(APPROVED_IN_BRAIN_VALUE)) return DesignStage.ApprovedInBrain;
  return value.startsWith(REJECTED_VALUE) ? DesignStage.Rejected : DesignStage.Other;
}

/**
 * Sets the value of the slot's `Design:` line, adding the line when there is none.
 * @throws When `state.md` cannot be read: writing then could lose what it holds.
 */
export function writeDesignLine(slotPath: string, value: string): void {
  const text = readFileSync(statePath(slotPath), "utf8");
  const lineEnding = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const designAt = findDesignLine(lines);
  if (designAt >= 0) lines[designAt] = `${DESIGN_LINE.exec(lines[designAt])?.[1] ?? "Design: "}${value}`;
  else lines.splice(lines[lines.length - 1] === "" ? -1 : lines.length, 0, "", `Design: ${value}`);
  writeSlotText(statePath(slotPath), lines.join(lineEnding));
}

/**
 * Where the slot works, and the brain location it recorded.
 * @throws {ApprovalError} When the slot names no working tree that exists.
 */
export function readSlotPlace(slotPath: string): SlotPlace {
  const stateText = readSlotText(statePath(slotPath));
  const workingTree = slotWorkingTrees(stateText).find((path) => existsSync(path));
  if (workingTree === undefined) {
    throw new ApprovalError(ApprovalProblem.NoWorkingTree, `${statePath(slotPath)} names no working tree that exists.`);
  }
  const namedPlace = BRAIN_LINE.exec(stateText)?.[1];
  return { workingTree: workingTree, ...(namedPlace === undefined ? {} : { namedPlace: namedPlace }) };
}

/**
 * Looks up the brain of the repository the slot works in.
 * @throws {ApprovalError} When the slot names no working tree that exists.
 */
export function resolveSlotBrain(slotPath: string, deps: ApprovalDeps): BrainResolution {
  const { workingTree, namedPlace } = readSlotPlace(slotPath);
  return resolveBrain({
    cwd: workingTree,
    dataDir: deps.dataDir,
    ...(namedPlace === undefined ? {} : { namedPlace: namedPlace }),
    ...(deps.homeDirectory === undefined ? {} : { homeDirectory: deps.homeDirectory }),
  });
}
