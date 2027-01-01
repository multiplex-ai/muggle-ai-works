import { realpathSync } from "fs";
import { repositoryKeyOfRemote } from "../setting/repositoryKey.js";
import { BrainKind, type BrainConnection } from "../setting/types.js";
import {
  BARE_REPOSITORY_START,
  GENERIC_NAME_WORDS,
  HOSTED_REPOSITORY_START,
  LONGER_NAME,
  LONGER_WORD,
  LOOKBEHIND_CHARACTERS,
  NAME_GAPS,
  NAME_START,
  PATH_START,
  PERCENT_ENCODED,
} from "./constants.js";
import { LeakKind, type LeakFinding } from "./types.js";

const fold = (text: string): string => text.normalize("NFKC").toLowerCase();

const decodePercent = (text: string): string =>
  text.replace(PERCENT_ENCODED, (encoded) => {
    try {
      return decodeURIComponent(encoded);
    } catch {
      return encoded;
    }
  });

// An escaped space first, or its backslash would read as a separator.
const foldPath = (text: string): string => fold(text).replace(/\\ /g, " ").replace(/[\\/]+/g, "/");

/** Whether `needle` stands on its own somewhere in `haystack`. A plain search, so long text stays fast. */
function includesAlone(haystack: string, needle: string, starts: readonly RegExp[], longer: RegExp): boolean {
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + 1)) {
    const before = haystack.slice(Math.max(0, at - LOOKBEHIND_CHARACTERS), at);
    const after = haystack.slice(at + needle.length, at + needle.length + 8);
    if (!longer.test(after) && starts.some((start) => start.test(before))) return true;
  }
  return false;
}

function folderForms(location: string, homeDirectory: string): string[] {
  const spellings = [location];
  try {
    spellings.push(realpathSync.native(location));
  } catch {
    // A folder out of reach is still known by its written path.
  }
  const home = foldPath(homeDirectory);
  const forms = spellings.map(foldPath).flatMap((path) => {
    const rest = path.startsWith(`${home}/`) ? path.slice(home.length) : "";
    return rest ? [path, `~${rest}`, `$home${rest}`, `\${home}${rest}`, `%userprofile%${rest}`] : [path];
  });
  return [...new Set(forms)].filter((form) => form.length > 1);
}

function nameWords(name: string): string[] {
  const words = fold(name).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  return words.length >= 2 && !words.every((word) => GENERIC_NAME_WORDS.has(word)) ? words : [];
}

/** Prepares a search for a brain's URL, `owner/name`, path and distinctive name. */
export function createMentionFinder(brain: BrainConnection, homeDirectory: string): (text: string) => Omit<LeakFinding, "label">[] {
  const repositoryKey = brain.kind === BrainKind.Git ? repositoryKeyOfRemote(brain.location) : undefined;
  const repositoryPath = repositoryKey && fold(repositoryKey.slice(repositoryKey.indexOf("/") + 1));
  const folders = brain.kind === BrainKind.Folder ? folderForms(brain.location, homeDirectory) : [];
  const name = nameWords(brain.name).join(" ");
  return (text) => {
    const findings: Omit<LeakFinding, "label">[] = [];
    const decoded = decodePercent(text);
    const spellings = decoded === text ? [text] : [text, decoded];
    const isMentioned = (toForm: (spelling: string) => string, needle: string, starts: readonly RegExp[], longer: RegExp): boolean =>
      spellings.some((spelling) => includesAlone(toForm(spelling), needle, starts, longer));

    if (repositoryPath && isMentioned(fold, repositoryPath, [BARE_REPOSITORY_START, HOSTED_REPOSITORY_START], LONGER_NAME)) {
      findings.push({ kind: LeakKind.Location, matched: repositoryPath });
    }
    const folder = folders.find((form) => isMentioned(foldPath, form, [PATH_START], LONGER_NAME));
    if (folder !== undefined) findings.push({ kind: LeakKind.Location, matched: folder });
    if (name && isMentioned((spelling) => fold(spelling).replace(NAME_GAPS, " "), name, [NAME_START], LONGER_WORD)) {
      findings.push({ kind: LeakKind.Name, matched: name });
    }
    return findings;
  };
}
