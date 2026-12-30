/**
 * Fold points: how far builds have read each section's signals. A build reads only new signals, arrived after their
 * section's fold point and referenced by no preference, and its write moves each fold point through the longest run of
 * new signals, in arrival order, that the build folded into a preference or set aside.
 */

import { TASTE_USER_SECTION_NAME } from "./constants.js";
import { buildSignalRefKey } from "./taste-context-join.js";
import { isIsoTime } from "./taste-iso-time.js";
import { listNamedTasteSections } from "./taste-named-sections.js";
import { resolveTasteSignalArrivalAt } from "./taste-signal-journal.js";
import { toTasteSignalRef } from "./taste-support-derivation.js";
import { TasteSignalKind, type ITasteFoldState, type ITasteProfile, type ITasteSignal, type TasteFoldPoints } from "./types.js";

/**
 * The section whose fold point a signal counts against: its project's, a project without a section included, or the
 * user-wide section's.
 * @param signal - The journaled signal.
 * @returns `user` or the project id.
 */
export function resolveTasteSignalSectionName(signal: Pick<ITasteSignal, "projectId">): string {
  return signal.projectId ?? TASTE_USER_SECTION_NAME;
}

/**
 * The key a reference to a journaled signal carries.
 * @param signal - The journaled signal.
 * @returns Its id, or its kind-and-time key when it has none.
 */
export function buildJournaledSignalKey(signal: Pick<ITasteSignal, "id" | "kind" | "recordedAt">): string {
  return buildSignalRefKey(toTasteSignalRef(signal));
}

/**
 * Each section's fold point before a write. Once a write has recorded fold points, they stand alone and a section
 * without one starts at the beginning; before that, each stored section starts from its distilled time.
 * @param foldState - The recorded fold points; undefined when no write has recorded any.
 * @param storedProfile - The stored profile, for the distilled times.
 * @returns Fold point per section name; a section absent starts at the beginning.
 */
export function resolveTasteFoldPoints<TPreference>(
  foldState: ITasteFoldState | undefined,
  storedProfile: ITasteProfile<TPreference>,
): TasteFoldPoints {
  if (foldState !== undefined) {
    return { ...foldState.foldPoints };
  }
  return Object.fromEntries(
    listNamedTasteSections(storedProfile).flatMap(([sectionName, storedSection]) =>
      isIsoTime(storedSection.distilledAt) ? [[sectionName, storedSection.distilledAt]] : [],
    ),
  );
}

function isAfterFoldPoint(signal: ITasteSignal, foldPoints: TasteFoldPoints): boolean {
  const foldPoint = foldPoints[resolveTasteSignalSectionName(signal)];
  return foldPoint === undefined || Date.parse(resolveTasteSignalArrivalAt(signal)) > Date.parse(foldPoint);
}

/**
 * The signals no build has accounted for: referenced by no stored preference, and arrived after their section's fold
 * point. While no stored preference is chat-backed, an unreferenced chat signal is new whatever its arrival, since builds
 * before chat capture left chat out.
 * @param journaledSignals - Every signal the journal holds.
 * @param foldPoints - Each section's fold point.
 * @param referencedSignalKeys - The keys of every reference the stored profile holds.
 * @param hasChatBackedPreference - Whether any stored preference is chat-backed.
 * @returns The new signals, in journal order.
 */
export function listNewTasteSignals(
  journaledSignals: readonly ITasteSignal[],
  foldPoints: TasteFoldPoints,
  referencedSignalKeys: ReadonlySet<string>,
  hasChatBackedPreference: boolean,
): ITasteSignal[] {
  return journaledSignals.filter(
    (signal) =>
      !referencedSignalKeys.has(buildJournaledSignalKey(signal)) &&
      (isAfterFoldPoint(signal, foldPoints) || (signal.kind === TasteSignalKind.ChatChoice && !hasChatBackedPreference)),
  );
}

function groupByArrival(sectionSignals: readonly ITasteSignal[]): ITasteSignal[][] {
  const signalsByArrival = new Map<number, ITasteSignal[]>();
  for (const signal of sectionSignals) {
    const arrivalTime = Date.parse(resolveTasteSignalArrivalAt(signal));
    signalsByArrival.set(arrivalTime, [...(signalsByArrival.get(arrivalTime) ?? []), signal]);
  }
  return [...signalsByArrival.entries()]
    .sort(([leftArrival], [rightArrival]) => leftArrival - rightArrival)
    .map(([, arrivalSignals]) => arrivalSignals);
}

/**
 * Move each section's fold point through the longest run of its new signals, in arrival order, that a write accounted
 * for, stopping at the first it did not. Signals that arrived in the same instant move it together or not at all, so an
 * accounted signal never carries the fold point past an unaccounted one beside it. A chat signal new only because no
 * preference is chat-backed sits before the fold point and moves nothing.
 * @param newSignals - The signals new before the write.
 * @param foldPoints - Each section's fold point before the write.
 * @param accountedSignalKeys - The keys of the signals the profile references after the write, and of those set aside.
 * @returns Fold point per section name after the write.
 */
export function advanceTasteFoldPoints(
  newSignals: readonly ITasteSignal[],
  foldPoints: TasteFoldPoints,
  accountedSignalKeys: ReadonlySet<string>,
): TasteFoldPoints {
  const signalsBySection = new Map<string, ITasteSignal[]>();
  for (const signal of newSignals.filter((newSignal) => isAfterFoldPoint(newSignal, foldPoints))) {
    const sectionName = resolveTasteSignalSectionName(signal);
    signalsBySection.set(sectionName, [...(signalsBySection.get(sectionName) ?? []), signal]);
  }
  const advancedFoldPoints: TasteFoldPoints = { ...foldPoints };
  for (const [sectionName, sectionSignals] of signalsBySection) {
    for (const arrivalSignals of groupByArrival(sectionSignals)) {
      if (!arrivalSignals.every((signal) => accountedSignalKeys.has(buildJournaledSignalKey(signal)))) {
        break;
      }
      advancedFoldPoints[sectionName] = resolveTasteSignalArrivalAt(arrivalSignals[0]);
    }
  }
  return advancedFoldPoints;
}
