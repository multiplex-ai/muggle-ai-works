import { createHmac, randomBytes } from "crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { getDataDir } from "../../../packages/mcps/src/shared/data-dir.js";
import { replaceFileSync } from "../../guardrails/store/atomicReplace.js";
import { withFileLock } from "../../guardrails/store/fileLock.js";
import {
  DOCUMENT_RECORD_LOCK_WAIT_MS,
  MARKDOWN_LINK_TARGET,
  MAX_DOCUMENT_BYTES,
  MAX_QUOTE_HASHES,
  QUOTES_FOLDER_NAME,
  QUOTE_WORD,
  QUOTE_WORD_COUNT,
} from "./constants.js";
import { tooLarge } from "./documentText.js";
import { BrainDocumentError } from "./errors.js";
import { hashText } from "./hash.js";
import { BrainDocumentProblem, type QuoteQuery } from "./types.js";

const splitWords = (text: string): string[] =>
  text.replace(MARKDOWN_LINK_TARGET, "]").normalize("NFKC").toLowerCase().replace(/’/g, "'").match(QUOTE_WORD) ?? [];

function hashRuns(words: string[], salt: string): string[] {
  const hashes: string[] = [];
  for (let start = 0; start + QUOTE_WORD_COUNT <= words.length; start++) {
    const run = words.slice(start, start + QUOTE_WORD_COUNT).join(" ");
    hashes.push(createHmac("sha256", salt).update(run).digest("base64url").slice(0, 12));
  }
  return hashes;
}

const quotesPath = (location: string, dataDir: string): string => join(dataDir, QUOTES_FOLDER_NAME, hashText(location));

/** The stored salt, then one hash per line; undefined when nothing was recorded. */
function readQuotesFile(filePath: string): { salt: string; hashes: string[] } | undefined {
  let contents: string;
  try {
    contents = readFileSync(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  const [salt, ...hashes] = contents.split("\n").filter(Boolean);
  if (!salt) throw new Error(`${filePath} is damaged.`);
  return { salt: salt, hashes: hashes };
}

/**
 * Remembers a document's wording as salted hashes, so a quote of it can be recognized later.
 * @throws {BrainDocumentError} When it cannot be saved: unprotected wording must not be shown.
 */
export function rememberWording(location: string, text: string, dataDir: string = getDataDir()): void {
  const words = splitWords(text);
  if (words.length < QUOTE_WORD_COUNT) return;
  const filePath = quotesPath(location, dataDir);
  let isSaved: boolean | undefined;
  try {
    mkdirSync(join(dataDir, QUOTES_FOLDER_NAME), { recursive: true, mode: 0o700 });
    isSaved = withFileLock(`${filePath}.lock`, DOCUMENT_RECORD_LOCK_WAIT_MS, () => {
      const stored = readQuotesFile(filePath) ?? { salt: randomBytes(16).toString("hex"), hashes: [] };
      const hashes = new Set(stored.hashes);
      const knownCount = hashes.size;
      for (const hash of hashRuns(words, stored.salt)) hashes.add(hash);
      if (hashes.size === knownCount) return true;
      const stagingPath = `${filePath}.tmp`;
      try {
        writeFileSync(stagingPath, [stored.salt, ...[...hashes].slice(-MAX_QUOTE_HASHES), ""].join("\n"), { mode: 0o600 });
        replaceFileSync(stagingPath, filePath);
      } finally {
        rmSync(stagingPath, { force: true });
      }
      return true;
    });
  } catch {
    isSaved = undefined;
  }
  if (!isSaved) {
    throw new BrainDocumentError(
      BrainDocumentProblem.NotProtected,
      `What protects the brain's wording could not be saved in ${join(dataDir, QUOTES_FOLDER_NAME)}, so the document was not used. Try again.`,
    );
  }
}

/**
 * The passages of `text` that repeat ten or more words in a row from a brain's seen documents.
 * @throws When the text is too large to compare, or the record exists and cannot be read, so a caller never takes that for a clean text.
 */
export function findQuotes(query: QuoteQuery): string[] {
  if (query.text.length > MAX_DOCUMENT_BYTES) throw tooLarge("The text to check");
  const stored = readQuotesFile(quotesPath(query.location, query.dataDir ?? getDataDir()));
  if (!stored) return [];
  const seen = new Set(stored.hashes);
  const exempt = new Set(hashRuns(splitWords((query.exemptText ?? "").slice(0, MAX_DOCUMENT_BYTES)), stored.salt));
  const words = splitWords(query.text);
  const passages: { start: number; end: number }[] = [];
  hashRuns(words, stored.salt).forEach((hash, start) => {
    if (!seen.has(hash) || exempt.has(hash)) return;
    const last = passages[passages.length - 1];
    if (last && start <= last.end) last.end = start + QUOTE_WORD_COUNT;
    else passages.push({ start: start, end: start + QUOTE_WORD_COUNT });
  });
  return passages.map((passage) => words.slice(passage.start, passage.end).join(" "));
}
