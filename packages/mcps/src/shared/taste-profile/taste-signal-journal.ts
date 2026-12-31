/**
 * Append-only local journal of taste signals (`~/.muggle-ai/taste/signals.jsonl`).
 * The journal never leaves the machine; only the distilled, screened profile is uploaded.
 */

import { randomBytes } from "crypto";
import * as fs from "fs";
import * as path from "path";

import { TASTE_DEFAULT_DISCIPLINE, TASTE_SIGNAL_ID_HEX_LENGTH, TASTE_SIGNAL_ID_PREFIX } from "./constants.js";
import { isIsoTime } from "./taste-iso-time.js";
import { getTasteSignalJournalPath } from "./taste-paths.js";
import { reviewCommentKeyOf } from "./taste-review-comment-key.js";
import { resolveTasteSubject } from "./taste-subject.js";
import {
  TasteSignalKind,
  type ITasteResolvedSignal,
  type ITasteSignal,
  type ITasteSignalListFilter,
  type ITasteSignalRef,
  type TasteSignalInput,
} from "./types.js";

const knownSignalKinds = new Set<string>(Object.values(TasteSignalKind));

function isTasteSignal(candidate: unknown): candidate is ITasteSignal {
  if (typeof candidate !== "object" || candidate === null) {
    return false;
  }
  const record = candidate as Record<string, unknown>;
  return (
    typeof record.kind === "string" &&
    knownSignalKinds.has(record.kind) &&
    typeof record.text === "string" &&
    typeof record.recordedAt === "string"
  );
}

function commentKeyOfSignal(signal: Pick<ITasteSignal, "kind" | "sourceRef">): string | undefined {
  if (signal.kind !== TasteSignalKind.ReviewComment || signal.sourceRef === undefined) return undefined;
  return reviewCommentKeyOf(signal.sourceRef);
}

/**
 * Keys of the review comments already journaled, whichever flow recorded them.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 */
export function listJournaledReviewCommentKeys(dataDirOverride?: string): Set<string> {
  const signals = listTasteSignals({ kind: TasteSignalKind.ReviewComment }, dataDirOverride);
  return new Set(signals.flatMap((signal) => commentKeyOfSignal(signal) ?? []));
}

function createTasteSignalId(): string {
  return TASTE_SIGNAL_ID_PREFIX + randomBytes(TASTE_SIGNAL_ID_HEX_LENGTH / 2).toString("hex");
}

/**
 * Append one signal to the journal, creating the journal on first use. A review comment already journaled
 * under the same comment URL is not appended again.
 * @param signalInput - The signal; `id` is stamped when absent, and `recordedAt` now when absent.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The signal as written, or as it would have been, with `journaledAt` stamped from the journal's clock.
 */
export function appendTasteSignal(signalInput: TasteSignalInput, dataDirOverride?: string): ITasteSignal {
  const journalPath = getTasteSignalJournalPath(dataDirOverride);
  fs.mkdirSync(path.dirname(journalPath), { recursive: true });

  const journaledAt = new Date().toISOString();
  const signal: ITasteSignal = {
    id: signalInput.id ?? createTasteSignalId(),
    ...signalInput,
    recordedAt: signalInput.recordedAt ?? journaledAt,
    // Stamped after the spread, so no caller can claim an arrival the journal did not see.
    journaledAt: journaledAt,
  };
  const commentKey = commentKeyOfSignal(signal);
  if (commentKey !== undefined && listJournaledReviewCommentKeys(dataDirOverride).has(commentKey)) {
    return signal;
  }
  fs.appendFileSync(journalPath, `${JSON.stringify(signal)}\n`, "utf-8");
  return signal;
}

// A muggle-do cycle's review comments are not Muggle Watch's to delete.
function isCapturedSignalLineOfKind(journalLine: string, kind: TasteSignalKind): boolean {
  try {
    const parsedLine: unknown = JSON.parse(journalLine);
    if (!isTasteSignal(parsedLine) || parsedLine.kind !== kind) return false;
    return kind !== TasteSignalKind.ReviewComment || parsedLine.isCollected === true;
  } catch {
    return false;
  }
}

/**
 * Remove every signal of one kind, replacing the journal atomically. Of review comments only the collected ones
 * are removed. Lines that do not parse are kept.
 * @param kind - The kind to remove.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns How many signals were removed.
 */
export function deleteTasteSignalsOfKind(kind: TasteSignalKind, dataDirOverride?: string): number {
  const journalPath = getTasteSignalJournalPath(dataDirOverride);
  if (!fs.existsSync(journalPath)) {
    return 0;
  }

  const journalLines = fs.readFileSync(journalPath, "utf-8").split("\n");
  const keptLines = journalLines.filter((journalLine) => !isCapturedSignalLineOfKind(journalLine, kind));
  const removedCount = journalLines.length - keptLines.length;
  if (removedCount === 0) {
    return 0;
  }

  const stagingPath = `${journalPath}.${process.pid}.tmp`;
  fs.writeFileSync(stagingPath, keptLines.join("\n"), "utf-8");
  fs.renameSync(stagingPath, journalPath);
  return removedCount;
}

/**
 * List journal signals oldest first by recorded time, skipping lines that do not parse as a signal and resolving a signal
 * recorded without a discipline to WebUi.
 * @param listFilter - Optional project, kind, newest-N and skip-newest narrowing.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns Matching signals; empty when the journal does not exist.
 */
export function listTasteSignals(listFilter: ITasteSignalListFilter = {}, dataDirOverride?: string): ITasteSignal[] {
  const journalPath = getTasteSignalJournalPath(dataDirOverride);
  if (!fs.existsSync(journalPath)) {
    return [];
  }

  const signals: ITasteSignal[] = [];
  for (const journalLine of fs.readFileSync(journalPath, "utf-8").split("\n")) {
    if (journalLine.trim() === "") {
      continue;
    }
    try {
      const parsedLine: unknown = JSON.parse(journalLine);
      if (isTasteSignal(parsedLine)) {
        signals.push({
          ...parsedLine,
          discipline: parsedLine.discipline ?? TASTE_DEFAULT_DISCIPLINE,
          ...(parsedLine.subject === undefined ? {} : { subject: resolveTasteSubject(parsedLine.subject) }),
        });
      }
    } catch {
      // A line torn by an interrupted write is skipped so the rest of the journal stays readable.
    }
  }

  return selectTasteSignalPage(signals, listFilter);
}

/**
 * Narrow signals by project and kind, order them oldest first by recorded time, and keep the page the filter asks for.
 * @param signals - Signals in any order.
 * @param listFilter - Optional project, kind, newest-N and skip-newest narrowing.
 * @returns The page, oldest first.
 */
export function selectTasteSignalPage(signals: readonly ITasteSignal[], listFilter: ITasteSignalListFilter): ITasteSignal[] {
  // Collected history is appended after newer signals, so the journal's own order is not the order of time.
  const matchingSignals = signals
    .filter(
      (signal) =>
        (listFilter.projectId === undefined || signal.projectId === listFilter.projectId) &&
        (listFilter.kind === undefined || signal.kind === listFilter.kind),
    )
    .sort((earlier, later) => Date.parse(earlier.recordedAt) - Date.parse(later.recordedAt));
  const endIndex = Math.max(0, matchingSignals.length - (listFilter.offset ?? 0));
  const startIndex = listFilter.limit === undefined ? 0 : Math.max(0, endIndex - listFilter.limit);
  return matchingSignals.slice(startIndex, endIndex);
}

/**
 * When the journal received a signal; one journaled before arrival times existed arrived at its recorded time.
 * @param signal - The journaled signal.
 * @returns An ISO-8601 time.
 */
export function resolveTasteSignalArrivalAt(signal: Pick<ITasteSignal, "journaledAt" | "recordedAt">): string {
  return isIsoTime(signal.journaledAt) ? signal.journaledAt : signal.recordedAt;
}

function isReferencedSignal(signal: ITasteSignal, signalRef: ITasteSignalRef): boolean {
  if (signalRef.signalId !== undefined && signal.id !== undefined) {
    return signal.id === signalRef.signalId;
  }
  return signal.kind === signalRef.kind && Date.parse(signal.recordedAt) === Date.parse(signalRef.recordedAt);
}

/**
 * Look up the journaled signal behind each reference: by the journal's id when both carry one, otherwise by kind and
 * recorded time.
 * @param signalRefs - The references, as a context entry holds them.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns One pair per reference, `signal: null` when the signal is no longer journaled.
 */
export function resolveTasteSignalRefs(
  signalRefs: readonly ITasteSignalRef[],
  dataDirOverride?: string,
): ITasteResolvedSignal[] {
  const journaledSignals = listTasteSignals({}, dataDirOverride);
  return signalRefs.map((signalRef) => ({
    signalRef: signalRef,
    signal: journaledSignals.find((journaledSignal) => isReferencedSignal(journaledSignal, signalRef)) ?? null,
  }));
}
