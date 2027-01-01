import { parseHeading } from "../map/heading.js";
import { BrainSection } from "../map/types.js";
import { MAX_EXCERPT_CHARACTERS, MAX_SEARCH_HITS, MAX_SEARCH_TERMS } from "./constants.js";
import { toDocumentPath } from "./documentPath.js";
import { decodeText } from "./documentText.js";
import { BrainDocumentError } from "./errors.js";
import { rememberWording } from "./quotes.js";
import { BrainDocumentProblem, type BrainDocument, type BrainSearchHit, type BrainSearchResult, type OpenBrain } from "./types.js";

/**
 * Opens one document, remembering its wording for the leak check.
 * @returns undefined when there is no such document.
 * @throws {BrainDocumentError} When the path is not a document's, or the document cannot be read.
 */
export function readDocument(brain: OpenBrain, writtenPath: string): BrainDocument | undefined {
  const path = toDocumentPath(writtenPath);
  const bytes = brain.source.read(path);
  if (!bytes) return undefined;
  const text = decodeText(bytes);
  if (text === undefined) throw new BrainDocumentError(BrainDocumentProblem.NotText, `${path} is not UTF-8 text.`);
  rememberWording(brain.connection.location, text, brain.dataDir);
  return { path: path, text: text };
}

const fold = (text: string): string => text.normalize("NFKC").toLowerCase();

function findSection(brain: OpenBrain, path: string): BrainSection | undefined {
  return Object.values(BrainSection)
    .filter((section) => path === brain.sections[section] || path.startsWith(`${brain.sections[section]}/`))
    .sort((left, right) => brain.sections[right].length - brain.sections[left].length)[0];
}

function scoreDocument(brain: OpenBrain, document: BrainDocument, terms: string[]): { hit: BrainSearchHit; score: number } | undefined {
  const lines = document.text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const title = lines.map(parseHeading).find((heading) => heading !== undefined)?.text ?? document.path;
  const countTerms = (text: string): number => {
    const folded = fold(text);
    return terms.filter((term) => folded.includes(term)).length;
  };
  const matchedCount = countTerms(`${document.path}\n${document.text}`);
  if (matchedCount === 0) return undefined;
  const lineCounts = lines.map(countTerms);
  const bestCount = lineCounts.reduce((best, count) => Math.max(best, count), 0);
  const lineAt = lineCounts.indexOf(bestCount);
  const section = findSection(brain, document.path);
  return {
    hit: {
      path: document.path,
      title: title,
      ...(section ? { section: section } : {}),
      excerpt: lines[lineAt].trim().slice(0, MAX_EXCERPT_CHARACTERS),
      lineNumber: lineAt + 1,
    },
    // How many of the words appear decides; then the title, then how closely together they stand.
    score: matchedCount * 10_000 + countTerms(`${title}\n${document.path}`) * 100 + bestCount,
  };
}

/** Searches every document for any of the words, those with most of them first. */
export function findDocuments(brain: OpenBrain, words: string): BrainSearchResult {
  const terms = [...new Set(fold(words).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])].slice(0, MAX_SEARCH_TERMS);
  if (terms.length === 0) return { hits: [], isIncomplete: false };
  const listing = brain.source.list();
  const scored: { hit: BrainSearchHit; score: number }[] = [];
  let searchedCount = 0;
  for (const { path, bytes } of brain.source.readEach(listing.paths)) {
    const text = decodeText(bytes);
    if (text === undefined) continue;
    searchedCount += 1;
    const found = scoreDocument(brain, { path: path, text: text }, terms);
    if (found) scored.push(found);
  }
  scored.sort((left, right) => right.score - left.score || (left.hit.path < right.hit.path ? -1 : 1));
  const hits = scored.slice(0, MAX_SEARCH_HITS).map((found) => found.hit);
  for (const hit of hits) rememberWording(brain.connection.location, hit.excerpt, brain.dataDir);
  return { hits: hits, isIncomplete: listing.isIncomplete || searchedCount < listing.paths.length || scored.length > hits.length };
}
