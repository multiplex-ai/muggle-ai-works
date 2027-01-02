import { renameSync, writeFileSync } from "fs";
import { join } from "path";
import { LAST_SEEN_FILE_NAME } from "../pr-watch/constants.js";
import { asRecord, readJsonRecord } from "../pr-watch/slotFiles.js";
import { DecisionChannel, DecisionState, type DecisionReadout, type DecisionRecord } from "./types.js";

/** The `last_seen.json` key of one PR: `<owner>/<repo>#<n>`. */
export function lastSeenPrKey(repo: string, prNumber: number): string {
  return `${repo}#${prNumber}`;
}

function nullableNumber(candidate: unknown): number | null {
  return typeof candidate === "number" && Number.isFinite(candidate) ? candidate : null;
}

function nullableString(candidate: unknown): string | null {
  return typeof candidate === "string" ? candidate : null;
}

function nullableChannel(candidate: unknown): DecisionChannel | null {
  return Object.values(DecisionChannel).find((channel) => channel === candidate) ?? null;
}

// Written by hand or by an older build, an entry is read field by field so one bad value cannot crash a read.
function toDecisionRecord(candidate: unknown): DecisionRecord | null {
  const fields = asRecord(candidate);
  const state = Object.values(DecisionState).find((decisionState) => decisionState === fields.state);
  const commentId = nullableNumber(fields.commentId);
  if (!state || commentId === null) return null;
  return {
    state: state,
    question: nullableString(fields.question) ?? "",
    options: Array.isArray(fields.options) ? fields.options.filter((option): option is string => typeof option === "string") : [],
    defaultOption: nullableNumber(fields.defaultOption),
    defaultAfterEpochSeconds: nullableNumber(fields.defaultAfterEpochSeconds),
    commentId: commentId,
    choice: nullableNumber(fields.choice),
    choiceText: nullableString(fields.choiceText),
    answeredBy: nullableString(fields.answeredBy),
    answeredAtEpochSeconds: nullableNumber(fields.answeredAtEpochSeconds),
    blocks: nullableString(fields.blocks) ?? "",
    channel: nullableChannel(fields.channel) ?? DecisionChannel.PullRequest,
    documentPath: nullableString(fields.documentPath),
    fallbackFrom: nullableChannel(fields.fallbackFrom),
    fallbackReason: nullableString(fields.fallbackReason),
    ticketIssueId: nullableString(fields.ticketIssueId),
    ticketIdentifier: nullableString(fields.ticketIdentifier),
    ticketCommentId: nullableString(fields.ticketCommentId),
    ticketUrl: nullableString(fields.ticketUrl),
    threadCommentIds: Array.isArray(fields.threadCommentIds)
      ? fields.threadCommentIds.filter((commentId): commentId is number => Number.isInteger(commentId))
      : [],
  };
}

/** Every decision one PR's `last_seen.json` entry records, by decision id; malformed entries are left out. */
export function decisionRecordsIn(prEntry: unknown): Record<string, DecisionRecord> {
  const records: Record<string, DecisionRecord> = {};
  for (const [decisionId, candidate] of Object.entries(asRecord(asRecord(prEntry).decisions))) {
    const record = toDecisionRecord(candidate);
    if (record) records[decisionId] = record;
  }
  return records;
}

/** Every decision one PR's `last_seen.json` entry records, by decision id; malformed entries are left out. */
export function readDecisionRecords(slotPath: string, prKey: string): Record<string, DecisionRecord> {
  return decisionRecordsIn(readJsonRecord(join(slotPath, LAST_SEEN_FILE_NAME))[prKey]);
}

/** Every decision a slot's `last_seen.json` records, across all of its PR entries. */
export function readAllDecisionRecords(slotPath: string): DecisionRecord[] {
  const lastSeen = readJsonRecord(join(slotPath, LAST_SEEN_FILE_NAME));
  return Object.values(lastSeen).flatMap((prEntry) => Object.values(decisionRecordsIn(prEntry)));
}

/** Every decision a slot's `last_seen.json` records across all of its PR entries, each with its id. */
export function readAllDecisionReadouts(slotPath: string): DecisionReadout[] {
  const lastSeen = readJsonRecord(join(slotPath, LAST_SEEN_FILE_NAME));
  return Object.values(lastSeen).flatMap((prEntry) =>
    Object.entries(decisionRecordsIn(prEntry)).map(([decisionId, record]) => ({ decisionId: decisionId, record: record })),
  );
}

/**
 * Records one decision under its PR's `last_seen.json` entry, keeping every other key of the file. The whole file is
 * rewritten beside the original and renamed over it, so the watch loop never reads a half-written document.
 */
export function writeDecisionRecord(slotPath: string, prKey: string, decisionId: string, record: DecisionRecord): void {
  const lastSeenPath = join(slotPath, LAST_SEEN_FILE_NAME);
  const lastSeen = readJsonRecord(lastSeenPath);
  const prEntry = asRecord(lastSeen[prKey]);
  const nextLastSeen = {
    ...lastSeen,
    [prKey]: { ...prEntry, decisions: { ...asRecord(prEntry.decisions), [decisionId]: record } },
  };
  const stagingPath = `${lastSeenPath}.${process.pid}.tmp`;
  writeFileSync(stagingPath, `${JSON.stringify(nextLastSeen, null, 2)}\n`);
  renameSync(stagingPath, lastSeenPath);
}
