/**
 * Refuses a write that would keep local services alive past their stack lease.
 *
 * Prepare records every service it launches in a tracking file, and the lease
 * stops those services once no run uses them. Flagging one `external: true`
 * — the mark for a process the user started by hand — or pushing its
 * `startedAt` forward to restart the no-run window keeps servers up with no job
 * on them. The ledger already ignores the flag on a launched service; this
 * gate makes the attempt fail loudly at the tool call, with the right move.
 */

import { readFileSync } from "node:fs";

import { isPrepareLaunchedService } from "../../packages/mcps/src/shared/service-stack/tracked-service-origin.js";
import type { ITrackingFile, ITrackingFileService } from "../../packages/mcps/src/shared/service-stack/service-stack-types.js";
import {
  EXTERNAL_SET_TRUE_IN_SHELL,
  EXTERNAL_TRUE_JSON,
  UTF8_BYTE_ORDER_MARK_PREFIX,
  FILE_WRITE_TOOL_NAMES,
  LEASE_BYPASS_DENIAL,
  PREPARE_TRACKING_DIR_MENTION,
  PREPARE_TRACKING_FILE_PATH,
} from "./constants.js";
import { isShellToolCall } from "./shellTool.js";
import {
  LeaseBypassKind,
  type CurrentTextReader,
  type FileEditStep,
  type HookInput,
  type LeaseBypassVerdict,
} from "./types.js";

function readCurrentText(filePath: string): string | null {
  try {
    return readFileSync(filePath, "utf-8");
  } catch {
    return null;
  }
}

function applyEditSteps(current: string, steps: FileEditStep[]): string {
  return steps.reduce((text, step) => {
    const oldText = step.old_string ?? "";
    if (oldText === "") return text;
    const newText = step.new_string ?? "";
    return step.replace_all ? text.split(oldText).join(newText) : text.replace(oldText, () => newText);
  }, current);
}

function parseTrackingFile(text: string | null): ITrackingFile | null {
  if (text === null) return null;
  try {
    const parsed = JSON.parse(text.replace(UTF8_BYTE_ORDER_MARK_PREFIX, "")) as unknown;
    return parsed !== null && typeof parsed === "object" ? (parsed as ITrackingFile) : null;
  } catch {
    return null;
  }
}

/**
 * The tracking file's contents after this write, or null when the tool call does not write one.
 *
 * Output shape: `{ before: "{...}" | null, after: "{...}", addedText: "\"external\": true" }`
 */
function proposedTrackingWrite(params: {
  input: HookInput;
  readCurrent: CurrentTextReader;
}): { before: string | null; after: string; addedText: string } | null {
  const toolInput = params.input.tool_input ?? {};
  const filePath = toolInput.file_path ?? "";
  if (!(FILE_WRITE_TOOL_NAMES as readonly string[]).includes(params.input.tool_name ?? "")) return null;
  if (!PREPARE_TRACKING_FILE_PATH.test(filePath)) return null;
  const before = params.readCurrent(filePath);
  if (params.input.tool_name === "Write") {
    const content = toolInput.content ?? "";
    return { before: before, after: content, addedText: content };
  }
  const steps: FileEditStep[] = toolInput.edits ?? [
    { old_string: toolInput.old_string, new_string: toolInput.new_string, replace_all: toolInput.replace_all },
  ];
  return {
    before: before,
    after: applyEditSteps(before ?? "", steps),
    addedText: steps.map((step) => step.new_string ?? "").join("\n"),
  };
}

function findEntryBefore(params: { entry: ITrackingFileService; before: ITrackingFile | null }): ITrackingFileService | undefined {
  return (params.before?.services ?? []).find(
    (previous) => typeof params.entry.pid === "number" && previous.pid === params.entry.pid,
  );
}

function isStartedAtMovedForward(params: { entry: ITrackingFileService; before: ITrackingFile | null }): boolean {
  const previous = findEntryBefore(params);
  if (previous?.startedAt === undefined || params.entry.startedAt === undefined) return false;
  const previousMs = Date.parse(previous.startedAt);
  const nextMs = Date.parse(params.entry.startedAt);
  return !Number.isNaN(previousMs) && !Number.isNaN(nextMs) && nextMs > previousMs;
}

function findTrackingWriteBypass(params: { before: string | null; after: string; addedText: string }): LeaseBypassKind | null {
  const afterFile = parseTrackingFile(params.after);
  // A write that leaves the file unparseable is judged on the text it adds.
  if (afterFile === null) return EXTERNAL_TRUE_JSON.test(params.addedText) ? LeaseBypassKind.ExternalOnLaunchedService : null;
  const beforeFile = parseTrackingFile(params.before);
  for (const entry of afterFile.services ?? []) {
    // Merged with its previous entry, so an edit that adds the flag alone still carries the launch record it sits beside.
    const merged = { ...findEntryBefore({ entry: entry, before: beforeFile }), ...entry };
    if (entry.external === true && isPrepareLaunchedService(merged)) return LeaseBypassKind.ExternalOnLaunchedService;
    if (isStartedAtMovedForward({ entry: entry, before: beforeFile })) return LeaseBypassKind.StartedAtMovedForward;
  }
  return null;
}

/**
 * Deny a write that would keep prepare-launched services alive past their lease.
 *
 * A Write, Edit or MultiEdit of a tracking file is denied when the file it leaves marks a launched service
 * `external: true`, or moves a running service's `startedAt` later. A shell command naming the tracking directory and
 * setting `external` true is denied outright: which entry it lands on cannot be read off the command. Prepare's own
 * writes — a new entry, a new pid, a removed entry, a user-started entry marked external — pass.
 *
 * @param input - The PreToolUse payload.
 * @param readCurrent - Reads the file's text before the write; the disk unless a test injects its own.
 * @returns The verdict, with the instruction handed back when denied.
 */
export function evaluateLeaseBypass(input: HookInput, readCurrent: CurrentTextReader = readCurrentText): LeaseBypassVerdict {
  if (isShellToolCall(input)) {
    const command = input.tool_input?.command ?? "";
    const isRewrite = PREPARE_TRACKING_DIR_MENTION.test(command) && EXTERNAL_SET_TRUE_IN_SHELL.test(command);
    return isRewrite
      ? { deny: true, kind: LeaseBypassKind.ShellTrackingRewrite, reason: LEASE_BYPASS_DENIAL }
      : { deny: false };
  }
  const proposed = proposedTrackingWrite({ input: input, readCurrent: readCurrent });
  if (proposed === null) return { deny: false };
  const kind = findTrackingWriteBypass(proposed);
  return kind === null ? { deny: false } : { deny: true, kind: kind, reason: LEASE_BYPASS_DENIAL };
}
