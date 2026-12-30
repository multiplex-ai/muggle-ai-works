/**
 * Derives a preference's support from the journaled signals it references, so no build sends a count or a time: each
 * reference resolves against the journal by its signal's id, or by kind and recorded time for a signal journaled without
 * one, and the journal supplies the signal's kind, time and polarity.
 */

import { buildSignalKindTimeKey, buildSignalRefKey, listEvidenceSignalRefs, uniteSignalRefs } from "./taste-context-join.js";
import { earliestIsoTime, latestIsoTime } from "./taste-iso-time.js";
import { countRepeatCorrectionsByDay, mergeRepeatCorrectionsByDay, sumRepeatCorrections } from "./taste-repeat-corrections.js";
import type {
  ITasteSignal,
  ITasteSignalIndex,
  ITasteSignalRef,
  ITasteSupport,
  ITasteWrittenPreference,
  TasteStoredSupport,
} from "./types.js";

/**
 * The reference that names a journaled signal: by its id, and by kind and recorded time when it has none.
 * @param signal - The journaled signal.
 * @returns The reference.
 */
export function toTasteSignalRef(signal: Pick<ITasteSignal, "id" | "kind" | "recordedAt">): ITasteSignalRef {
  return { kind: signal.kind, recordedAt: signal.recordedAt, ...(signal.id === undefined ? {} : { signalId: signal.id }) };
}

/**
 * Index journaled signals for resolving references.
 * @param journaledSignals - Every signal the journal holds.
 * @returns The signals by reference key, and the signals sharing each kind and recorded time.
 */
export function indexTasteSignals(journaledSignals: readonly ITasteSignal[]): ITasteSignalIndex {
  const signalsByRefKey = new Map<string, ITasteSignal>();
  const signalsByKindTime = new Map<string, ITasteSignal[]>();
  for (const journaledSignal of journaledSignals) {
    const signalRefKey = buildSignalRefKey(toTasteSignalRef(journaledSignal));
    if (!signalsByRefKey.has(signalRefKey)) {
      signalsByRefKey.set(signalRefKey, journaledSignal);
    }
    const kindTimeKey = buildSignalKindTimeKey(journaledSignal);
    signalsByKindTime.set(kindTimeKey, [...(signalsByKindTime.get(kindTimeKey) ?? []), journaledSignal]);
  }
  return { signalsByRefKey: signalsByRefKey, signalsByKindTime: signalsByKindTime };
}

/**
 * Name each signal as the journal does: a reference by id takes the journaled kind and recorded time, and one by kind
 * and time alone takes the id of the journaled signal it matches. A reference the journal cannot resolve stays as given.
 * @param signalRefs - One preference's references, or one build's set-aside entries.
 * @param signalIndex - The journal, indexed.
 * @returns The references, one per signal, oldest first.
 */
export function canonicalizeTasteSignalRefs(signalRefs: readonly ITasteSignalRef[], signalIndex: ITasteSignalIndex): ITasteSignalRef[] {
  const claimedSignalIds = new Set<string>();
  const identifiedRefs = signalRefs.flatMap((signalRef) => {
    if (signalRef.signalId === undefined) {
      return [];
    }
    claimedSignalIds.add(signalRef.signalId);
    const journaledSignal = signalIndex.signalsByRefKey.get(signalRef.signalId);
    return [journaledSignal === undefined ? signalRef : toTasteSignalRef(journaledSignal)];
  });
  const anonymousRefs = signalRefs
    .filter((signalRef) => signalRef.signalId === undefined)
    .map((signalRef) => {
      const candidateSignals = signalIndex.signalsByKindTime.get(buildSignalKindTimeKey(signalRef)) ?? [];
      // An excerpt of a signal also cited by id names that signal, not another one recorded in the same instant.
      const matchedSignal =
        candidateSignals.find((candidateSignal) => candidateSignal.id !== undefined && claimedSignalIds.has(candidateSignal.id)) ??
        candidateSignals.find((candidateSignal) => candidateSignal.id === undefined || !claimedSignalIds.has(candidateSignal.id));
      if (matchedSignal?.id !== undefined) {
        claimedSignalIds.add(matchedSignal.id);
      }
      return matchedSignal === undefined ? signalRef : toTasteSignalRef(matchedSignal);
    });
  return uniteSignalRefs(identifiedRefs, anonymousRefs);
}

/**
 * A preference with its references named as the journal names them, the signals its evidence was excerpted from
 * among them.
 * @param preference - A stored or written preference.
 * @param signalIndex - The journal, indexed.
 * @returns The preference with its references canonical, one per signal.
 */
export function canonicalizePreferenceSignalRefs<TPreference extends Pick<ITasteWrittenPreference, "signalRefs" | "evidence">>(
  preference: TPreference,
  signalIndex: ITasteSignalIndex,
): TPreference {
  return {
    ...preference,
    signalRefs: canonicalizeTasteSignalRefs(
      [...(preference.signalRefs ?? []), ...listEvidenceSignalRefs(preference.evidence)],
      signalIndex,
    ),
  };
}

/**
 * Signal ids some references name that neither the journal nor any stored reference holds. A stored reference whose
 * signal left the journal is support the profile already counted, so naming it again is no error.
 * @param signalRefs - The references and set-aside entries a build sent.
 * @param signalIndex - The journal, indexed.
 * @param storedSignalRefKeys - The keys of every reference the stored profile holds.
 * @returns Each unknown id once.
 */
export function findUnknownTasteSignalIds(
  signalRefs: readonly ITasteSignalRef[],
  signalIndex: ITasteSignalIndex,
  storedSignalRefKeys: ReadonlySet<string>,
): string[] {
  return [
    ...new Set(
      signalRefs.flatMap((signalRef) =>
        signalRef.signalId === undefined ||
        signalIndex.signalsByRefKey.has(signalRef.signalId) ||
        storedSignalRefKeys.has(signalRef.signalId)
          ? []
          : [signalRef.signalId],
      ),
    ),
  ];
}

// A chat reference whose signal left the journal has no polarity, so it never counts as a correction.
function resolveSupportSignals(
  signalRefs: readonly ITasteSignalRef[],
  signalIndex: ITasteSignalIndex,
): Pick<ITasteSignal, "kind" | "polarity" | "recordedAt">[] {
  return signalRefs.map((signalRef) => {
    const journaledPolarity = signalIndex.signalsByRefKey.get(buildSignalRefKey(signalRef))?.polarity;
    return {
      kind: signalRef.kind,
      recordedAt: signalRef.recordedAt,
      ...(journaledPolarity === undefined ? {} : { polarity: journaledPolarity }),
    };
  });
}

function deriveSupport(
  signalCount: number,
  priorSupport: Partial<TasteStoredSupport>,
  signalRefs: readonly ITasteSignalRef[],
  signalIndex: ITasteSignalIndex,
): ITasteSupport {
  const recordedTimes = signalRefs.map((signalRef) => signalRef.recordedAt);
  const firstSeenAt = earliestIsoTime([priorSupport.firstSeenAt, ...recordedTimes]);
  const repeatCorrectionsByDay =
    firstSeenAt === undefined
      ? { ...(priorSupport.repeatCorrectionsByDay ?? {}) }
      : mergeRepeatCorrectionsByDay(
          priorSupport.repeatCorrectionsByDay,
          countRepeatCorrectionsByDay(resolveSupportSignals(signalRefs, signalIndex), firstSeenAt),
        );
  return {
    signalCount: signalCount,
    ...(firstSeenAt === undefined ? {} : { firstSeenAt: firstSeenAt }),
    // Only a new preference with no reference has no time at all, and the fold refuses it for missing evidence.
    lastSeenAt: latestIsoTime([priorSupport.lastSeenAt, ...recordedTimes]) ?? priorSupport.lastSeenAt ?? "",
    repeatCorrectionCount: Math.max(sumRepeatCorrections(repeatCorrectionsByDay), priorSupport.repeatCorrectionCount ?? 0),
    repeatCorrectionsByDay: repeatCorrectionsByDay,
  };
}

/**
 * Support of a preference the profile already holds: the stored count plus the signals newly referenced, never below
 * its distinct references; first seen the earlier and last seen the later of the stored time and its references'; and
 * per UTC day the larger of the stored repeat corrections and those its references show after first seen. What a build
 * sends for any of them is not read.
 * @param storedSupport - The support as stored.
 * @param storedSignalRefs - The references the stored count already covers.
 * @param signalRefs - Every reference after the write, stored ones included, one per signal.
 * @param signalIndex - The journal, indexed.
 * @returns The derived support, never lower than stored.
 */
export function deriveStoredTasteSupport(
  storedSupport: TasteStoredSupport,
  storedSignalRefs: readonly ITasteSignalRef[],
  signalRefs: readonly ITasteSignalRef[],
  signalIndex: ITasteSignalIndex,
): ITasteSupport {
  const newSignalRefCount = Math.max(0, signalRefs.length - uniteSignalRefs(storedSignalRefs).length);
  return deriveSupport(
    Math.max(storedSupport.signalCount + newSignalRefCount, signalRefs.length),
    storedSupport,
    signalRefs,
    signalIndex,
  );
}

/**
 * Support of a preference new to the profile, from its references. A preference restored from a seed may carry the
 * seed's count and times, which only raise what its references give.
 * @param seedSupport - The count and times the build sent; a seed restore's, or none.
 * @param signalRefs - Its references, one per signal.
 * @param signalIndex - The journal, indexed.
 * @returns The derived support.
 */
export function deriveNewTasteSupport(
  seedSupport: Pick<ITasteWrittenPreference, "signalCount" | "lastSeenAt" | "firstSeenAt">,
  signalRefs: readonly ITasteSignalRef[],
  signalIndex: ITasteSignalIndex,
): ITasteSupport {
  return deriveSupport(
    Math.max(signalRefs.length, seedSupport.signalCount ?? 0),
    { firstSeenAt: seedSupport.firstSeenAt, lastSeenAt: seedSupport.lastSeenAt },
    signalRefs,
    signalIndex,
  );
}

/**
 * Support of a merge's survivor: both counts summed less the signals both reference, never below the distinct
 * references of the union; the earlier first seen and later last seen of both; and per UTC day the larger of either
 * side's count and the repeat corrections the union shows.
 * @param survivorSupport - The surviving preference's support.
 * @param survivorSignalRefs - Its references.
 * @param absorbedSupport - The absorbed preference's support.
 * @param absorbedSignalRefs - Its references.
 * @param signalRefs - The union of both, one per signal.
 * @param signalIndex - The journal, indexed.
 * @returns The merged support.
 */
export function deriveMergedTasteSupport(
  survivorSupport: TasteStoredSupport,
  survivorSignalRefs: readonly ITasteSignalRef[],
  absorbedSupport: TasteStoredSupport,
  absorbedSignalRefs: readonly ITasteSignalRef[],
  signalRefs: readonly ITasteSignalRef[],
  signalIndex: ITasteSignalIndex,
): ITasteSupport {
  const sharedSignalRefCount = Math.max(
    0,
    uniteSignalRefs(survivorSignalRefs).length + uniteSignalRefs(absorbedSignalRefs).length - signalRefs.length,
  );
  return deriveSupport(
    Math.max(survivorSupport.signalCount + absorbedSupport.signalCount - sharedSignalRefCount, signalRefs.length),
    {
      firstSeenAt: earliestIsoTime([survivorSupport.firstSeenAt, absorbedSupport.firstSeenAt]),
      lastSeenAt: latestIsoTime([survivorSupport.lastSeenAt, absorbedSupport.lastSeenAt]),
      repeatCorrectionsByDay: mergeRepeatCorrectionsByDay(survivorSupport.repeatCorrectionsByDay, absorbedSupport.repeatCorrectionsByDay),
      repeatCorrectionCount: Math.max(survivorSupport.repeatCorrectionCount ?? 0, absorbedSupport.repeatCorrectionCount ?? 0),
    },
    signalRefs,
    signalIndex,
  );
}
