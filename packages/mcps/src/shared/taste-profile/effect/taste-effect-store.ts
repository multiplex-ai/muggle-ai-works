/**
 * Local store of taste effect data (`~/.muggle-ai/taste/effect/`): append-only applications and comparison results,
 * keyed by preference id. Never uploaded.
 */

import * as fs from "fs";
import * as path from "path";

import { getTasteApplicationsPath, getTasteComparisonsPath } from "./taste-effect-paths.js";
import {
  TasteApplicationOutcome,
  TasteConsumer,
  type ITasteApplication,
  type ITasteComparisonResult,
  type ITasteKeptViolationAnnotation,
} from "./types.js";

const knownConsumers = new Set<string>(Object.values(TasteConsumer));
const knownOutcomes = new Set<string>(Object.values(TasteApplicationOutcome));

function isTasteApplication(candidate: unknown): candidate is ITasteApplication {
  if (typeof candidate !== "object" || candidate === null) {
    return false;
  }
  const record = candidate as Record<string, unknown>;
  return (
    typeof record.preferenceId === "string" &&
    typeof record.consumer === "string" &&
    knownConsumers.has(record.consumer) &&
    typeof record.outcome === "string" &&
    knownOutcomes.has(record.outcome) &&
    typeof record.recordedAt === "string"
  );
}

function isTasteComparisonResult(candidate: unknown): candidate is ITasteComparisonResult {
  if (typeof candidate !== "object" || candidate === null) {
    return false;
  }
  const record = candidate as Record<string, unknown>;
  return (
    typeof record.preferenceId === "string" &&
    typeof record.situationCount === "number" &&
    typeof record.withProfileFollowedCount === "number" &&
    typeof record.withoutProfileFollowedCount === "number" &&
    typeof record.reportPath === "string" &&
    typeof record.comparedAt === "string"
  );
}

function appendJsonLines(journalPath: string, journalEntries: readonly unknown[]): void {
  if (journalEntries.length === 0) {
    return;
  }
  fs.mkdirSync(path.dirname(journalPath), { recursive: true });
  fs.appendFileSync(journalPath, journalEntries.map((journalEntry) => `${JSON.stringify(journalEntry)}\n`).join(""), "utf-8");
}

// A line that does not parse, or no longer matches the shape, is skipped rather than failing the read.
function readJsonLines<T>(journalPath: string, isExpectedShape: (candidate: unknown) => candidate is T): T[] {
  if (!fs.existsSync(journalPath)) {
    return [];
  }
  return fs
    .readFileSync(journalPath, "utf-8")
    .split("\n")
    .flatMap((journalLine) => {
      if (journalLine.trim().length === 0) {
        return [];
      }
      try {
        const parsedLine: unknown = JSON.parse(journalLine);
        return isExpectedShape(parsedLine) ? [parsedLine] : [];
      } catch {
        return [];
      }
    });
}

/**
 * Append applications to the local journal, creating it on first use.
 * @param applications - The applications to record.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 */
export function appendTasteApplications(applications: readonly ITasteApplication[], dataDirOverride?: string): void {
  appendJsonLines(getTasteApplicationsPath(dataDirOverride), applications);
}

/**
 * Every recorded application, oldest first.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The applications; empty when none were recorded.
 */
export function listTasteApplications(dataDirOverride?: string): ITasteApplication[] {
  return readJsonLines(getTasteApplicationsPath(dataDirOverride), isTasteApplication);
}

/**
 * Append comparison results to the local journal, creating it on first use.
 * @param comparisonResults - One result per compared preference.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 */
export function appendTasteComparisonResults(
  comparisonResults: readonly ITasteComparisonResult[],
  dataDirOverride?: string,
): void {
  appendJsonLines(getTasteComparisonsPath(dataDirOverride), comparisonResults);
}

/**
 * Every recorded comparison result, oldest first.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The results; empty when no comparison was recorded.
 */
export function listTasteComparisonResults(dataDirOverride?: string): ITasteComparisonResult[] {
  return readJsonLines(getTasteComparisonsPath(dataDirOverride), isTasteComparisonResult);
}

// A rekeyed application records when it was rewritten; a comparison result is a measurement and keeps only its own time.
function rekeyJournalLine(
  journalLine: string,
  survivorIdByAbsorbedId: ReadonlyMap<string, string>,
  rekeyedAt: string | undefined,
): string {
  try {
    const parsedLine = JSON.parse(journalLine) as { preferenceId?: unknown };
    const survivorId = typeof parsedLine.preferenceId === "string" ? survivorIdByAbsorbedId.get(parsedLine.preferenceId) : undefined;
    return survivorId === undefined
      ? journalLine
      : JSON.stringify({ ...parsedLine, preferenceId: survivorId, ...(rekeyedAt === undefined ? {} : { updatedAt: rekeyedAt }) });
  } catch {
    return journalLine;
  }
}

function rekeyJournal(journalPath: string, survivorIdByAbsorbedId: ReadonlyMap<string, string>, rekeyedAt?: string): void {
  if (!fs.existsSync(journalPath)) {
    return;
  }
  const journalLines = fs.readFileSync(journalPath, "utf-8").split("\n");
  const rekeyedLines = journalLines.map((journalLine) => rekeyJournalLine(journalLine, survivorIdByAbsorbedId, rekeyedAt));
  if (rekeyedLines.every((rekeyedLine, lineIndex) => rekeyedLine === journalLines[lineIndex])) {
    return;
  }
  const stagingPath = `${journalPath}.${process.pid}.tmp`;
  fs.writeFileSync(stagingPath, rekeyedLines.join("\n"), "utf-8");
  fs.renameSync(stagingPath, journalPath);
}

/**
 * Move the applications and comparison results recorded under merged ids to the ids that absorbed them, so effect
 * follows a preference through convergence; each application moved records `updatedAt`. Lines that do not parse are
 * kept as they are.
 * @param survivorIdByAbsorbedId - Each absorbed id with the id that absorbed it.
 * @param rekeyedAt - ISO-8601 time of the merge.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 */
export function rekeyTasteEffectRecords(
  survivorIdByAbsorbedId: ReadonlyMap<string, string>,
  rekeyedAt: string,
  dataDirOverride?: string,
): void {
  if (survivorIdByAbsorbedId.size === 0) {
    return;
  }
  rekeyJournal(getTasteApplicationsPath(dataDirOverride), survivorIdByAbsorbedId, rekeyedAt);
  rekeyJournal(getTasteComparisonsPath(dataDirOverride), survivorIdByAbsorbedId);
}

function annotateKeptLine(
  journalLine: string,
  annotationsByKey: ReadonlyMap<string, ITasteKeptViolationAnnotation>,
  annotatedAt: string,
): string {
  try {
    const parsedLine = JSON.parse(journalLine) as Partial<ITasteApplication>;
    if (parsedLine.consumer !== TasteConsumer.ArtifactCheck || parsedLine.outcome !== TasteApplicationOutcome.Violated) {
      return journalLine;
    }
    const annotation = annotationsByKey.get(`${parsedLine.preferenceId}\n${parsedLine.ref}\n${parsedLine.recordedAt}`);
    return annotation === undefined
      ? journalLine
      : JSON.stringify({ ...parsedLine, keptReason: annotation.keptReason, keptNote: annotation.keptNote, updatedAt: annotatedAt });
  } catch {
    return journalLine;
  }
}

/**
 * Mark the artifact check's violations the agent kept with its reason and words; each marked application records
 * `updatedAt` and stays Violated. Lines that do not parse are kept as they are.
 * @param keptViolations - The kept violations, each naming the application its judgment recorded.
 * @param annotatedAt - ISO-8601 time the agent kept them.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 */
export function annotateKeptTasteViolations(
  keptViolations: readonly ITasteKeptViolationAnnotation[],
  annotatedAt: string,
  dataDirOverride?: string,
): void {
  const journalPath = getTasteApplicationsPath(dataDirOverride);
  if (keptViolations.length === 0 || !fs.existsSync(journalPath)) {
    return;
  }
  const annotationsByKey = new Map(
    keptViolations.map((keptViolation) => [`${keptViolation.preferenceId}\n${keptViolation.ref}\n${keptViolation.recordedAt}`, keptViolation]),
  );
  const journalLines = fs.readFileSync(journalPath, "utf-8").split("\n");
  const annotatedLines = journalLines.map((journalLine) => annotateKeptLine(journalLine, annotationsByKey, annotatedAt));
  if (annotatedLines.every((annotatedLine, lineIndex) => annotatedLine === journalLines[lineIndex])) {
    return;
  }
  const stagingPath = `${journalPath}.${process.pid}.tmp`;
  fs.writeFileSync(stagingPath, annotatedLines.join("\n"), "utf-8");
  fs.renameSync(stagingPath, journalPath);
}

/**
 * Remove the applications and comparison results. Dated comparison reports are kept.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 */
export function clearTasteEffectJournals(dataDirOverride?: string): void {
  fs.rmSync(getTasteApplicationsPath(dataDirOverride), { force: true });
  fs.rmSync(getTasteComparisonsPath(dataDirOverride), { force: true });
}
