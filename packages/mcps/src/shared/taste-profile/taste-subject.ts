/**
 * A subject under its current name, and back under its former one for a backend that knows only that.
 */

import { TASTE_LEGACY_SUBJECT_ALIASES } from "./constants.js";
import { TasteLegacySubject, TasteSubject } from "./types.js";

const legacySubjectAliases: Readonly<Record<string, TasteSubject>> = TASTE_LEGACY_SUBJECT_ALIASES;

/**
 * A stored or captured subject under its current name: the former Writing reads as Text, any other value as itself.
 * @param subject - The subject as stored; absent on a record that predates subjects.
 * @returns The current subject, or undefined when none was stored.
 */
export function resolveTasteSubject(subject: TasteSubject | string | undefined): TasteSubject | undefined {
  if (subject === undefined) {
    return undefined;
  }
  return Object.prototype.hasOwnProperty.call(legacySubjectAliases, subject)
    ? legacySubjectAliases[subject]
    : (subject as TasteSubject);
}

/**
 * The name an older backend knows a subject by.
 * @param subject - A current subject.
 * @returns Its former name, or the subject itself when it was never renamed.
 */
export function toLegacyTasteSubject(subject: TasteSubject): TasteSubject | TasteLegacySubject {
  return Object.values(TasteLegacySubject).find((legacySubject) => legacySubjectAliases[legacySubject] === subject) ?? subject;
}
