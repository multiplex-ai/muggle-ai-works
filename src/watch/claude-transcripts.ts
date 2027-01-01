import { appendFileSync, closeSync, existsSync, openSync, readdirSync, readFileSync, readSync } from "../service-isolation/guarded-fs.js";
import { join } from "path";
import {
  AI_TITLE_ENTRY_TYPE,
  CUSTOM_TITLE_ENTRY_TYPE,
  MCP_SERVER_LISTING_SCAN_BYTES,
  MUGGLE_MCP_SERVER_NAME,
  TRANSCRIPT_SEARCH_CHUNK_BYTES,
  TRANSCRIPT_TAIL_BYTES,
  USAGE_LIMIT_API_ERROR,
} from "./constants.js";
import { cwdFromSessionHead, isLastLineUnterminated, optionalString, readFileHead, readFileTailLines } from "./field-parsers.js";
import type { LimitStop, TranscriptReadBudget } from "./types.js";

/** The transcript file of a Claude session, or undefined when no project holds one. */
export function findTranscriptPath(projectsDir: string, sessionId: string): string | undefined {
  let projectDirNames: string[];
  try {
    projectDirNames = readdirSync(projectsDir);
  } catch {
    return undefined;
  }
  const transcriptFileName = `${sessionId}.jsonl`;
  for (const projectDirName of projectDirNames) {
    const transcriptPath = join(projectsDir, projectDirName, transcriptFileName);
    if (existsSync(transcriptPath)) return transcriptPath;
  }
  return undefined;
}

interface TranscriptEntry {
  type?: unknown;
  uuid?: unknown;
  timestamp?: unknown;
  isSidechain?: unknown;
  isMeta?: unknown;
  apiError?: unknown;
  apiErrorParams?: { rate_limit_info?: { resetsAt?: unknown } };
  customTitle?: unknown;
  aiTitle?: unknown;
}

function parseTranscriptLine(line: string): TranscriptEntry | undefined {
  try {
    const parsed = JSON.parse(line) as unknown;
    return typeof parsed === "object" && parsed !== null ? (parsed as TranscriptEntry) : undefined;
  } catch {
    return undefined;
  }
}

// Only the main thread's own turns count; titles, cost rows, Remote Control
// links and hook output written after a stop do not continue it.
function isConversationTurn(entry: TranscriptEntry): boolean {
  return (entry.type === "user" || entry.type === "assistant") && entry.isSidechain !== true && entry.isMeta !== true;
}

/**
 * When the session's last main-thread turn was written, in epoch ms.
 *
 * @returns Undefined when the file is gone or that turn lies outside its tail.
 */
export function readLastTurnAtMs(transcriptPath: string): number | undefined {
  const lines = readFileTailLines(transcriptPath, TRANSCRIPT_TAIL_BYTES) ?? [];
  for (let index = lines.length - 1; index >= 0; index--) {
    const entry = parseTranscriptLine(lines[index]);
    if (entry === undefined || !isConversationTurn(entry)) continue;
    const turnAtMs = typeof entry.timestamp === "string" ? Date.parse(entry.timestamp) : Number.NaN;
    return Number.isNaN(turnAtMs) ? undefined : turnAtMs;
  }
  return undefined;
}

/**
 * The usage-limit notice a Claude session's last turn ended on, or undefined
 * when its last turn ended any other way, its transcript is gone, or that turn
 * lies outside the transcript's tail.
 *
 * Output shape: `{ noticeUuid: "8a8159d6-…", noticedAtMs: 1793296357120, resetsAtMs: 1793308800000 }`
 */
export function readLimitStop(projectsDir: string, sessionId: string): LimitStop | undefined {
  const transcriptPath = findTranscriptPath(projectsDir, sessionId);
  if (transcriptPath === undefined) return undefined;
  const lines = readFileTailLines(transcriptPath, TRANSCRIPT_TAIL_BYTES) ?? [];
  for (let index = lines.length - 1; index >= 0; index--) {
    const entry = parseTranscriptLine(lines[index]);
    if (entry === undefined || !isConversationTurn(entry)) continue;
    if (entry.type !== "assistant" || entry.apiError !== USAGE_LIMIT_API_ERROR) return undefined;
    const noticedAtMs = typeof entry.timestamp === "string" ? Date.parse(entry.timestamp) : Number.NaN;
    if (typeof entry.uuid !== "string" || Number.isNaN(noticedAtMs)) return undefined;
    const resetsAtSeconds = entry.apiErrorParams?.rate_limit_info?.resetsAt;
    return {
      noticeUuid: entry.uuid,
      noticedAtMs: noticedAtMs,
      ...(typeof resetsAtSeconds === "number" ? { resetsAtMs: resetsAtSeconds * 1000 } : {}),
    };
  }
  return undefined;
}

/**
 * The latest name the user gave a Claude session with `/rename`, or undefined
 * when it has none or its transcript is gone. Claude records the rename once,
 * wherever in the conversation it happened, so the whole transcript is read.
 */
export function readCustomTitle(projectsDir: string, sessionId: string): string | undefined {
  const transcriptPath = findTranscriptPath(projectsDir, sessionId);
  if (transcriptPath === undefined) return undefined;
  let transcript: string;
  try {
    transcript = readFileSync(transcriptPath, "utf-8");
  } catch {
    return undefined;
  }
  let customTitle: string | undefined;
  for (const line of transcript.split("\n")) {
    if (!line.includes(CUSTOM_TITLE_ENTRY_TYPE)) continue;
    const entry = parseTranscriptLine(line);
    if (entry?.type === CUSTOM_TITLE_ENTRY_TYPE) customTitle = optionalString(entry.customTitle) ?? customTitle;
  }
  return customTitle;
}

/**
 * The title claude.ai shows for a session: the last `custom-title` or
 * `ai-title` entry in its transcript's tail, or undefined when the tail
 * names none or the transcript is gone. A running session keeps writing
 * `ai-title` entries, so the tail holds the current one.
 */
export function readLatestTranscriptTitle(projectsDir: string, sessionId: string): string | undefined {
  const transcriptPath = findTranscriptPath(projectsDir, sessionId);
  if (transcriptPath === undefined) return undefined;
  const lines = readFileTailLines(transcriptPath, TRANSCRIPT_TAIL_BYTES) ?? [];
  for (let index = lines.length - 1; index >= 0; index--) {
    const line = lines[index];
    if (!line.includes(CUSTOM_TITLE_ENTRY_TYPE) && !line.includes(AI_TITLE_ENTRY_TYPE)) continue;
    const entry = parseTranscriptLine(line);
    if (entry?.type === CUSTOM_TITLE_ENTRY_TYPE) return optionalString(entry.customTitle);
    if (entry?.type === AI_TITLE_ENTRY_TYPE) return optionalString(entry.aiTitle);
  }
  return undefined;
}

/**
 * Record `title` as the session's newest title by appending a `custom-title`
 * entry to its transcript — the entry `/rename` writes — so claude.ai shows it
 * once the session restarts.
 *
 * @returns Whether the entry was written; false when the transcript is gone or cannot be written.
 */
export function appendCustomTitleEntry(projectsDir: string, sessionId: string, title: string): boolean {
  const transcriptPath = findTranscriptPath(projectsDir, sessionId);
  if (transcriptPath === undefined) return false;
  const entryLine = JSON.stringify({ type: CUSTOM_TITLE_ENTRY_TYPE, customTitle: title, sessionId: sessionId });
  try {
    // A transcript whose last line is unterminated gets a line break first, so the entry starts a line of its own.
    const separator = isLastLineUnterminated(transcriptPath) ? "\n" : "";
    appendFileSync(transcriptPath, `${separator}${entryLine}\n`);
    return true;
  } catch {
    return false;
  }
}

/** The complete lines of a session transcript's tail joined as JSONL, or undefined when the transcript is gone. */
export function readTranscriptTail(projectsDir: string, sessionId: string): string | undefined {
  const transcriptPath = findTranscriptPath(projectsDir, sessionId);
  if (transcriptPath === undefined) return undefined;
  return readFileTailLines(transcriptPath, TRANSCRIPT_TAIL_BYTES)?.join("\n");
}

function isMentionAt(line: string, url: string): boolean {
  let from = 0;
  for (let index = line.indexOf(url, from); index !== -1; index = line.indexOf(url, from)) {
    // `/pull/88` is not a mention of `/pull/881`.
    if (!/[0-9A-Za-z]/.test(line.charAt(index + url.length))) return true;
    from = index + url.length;
  }
  return false;
}

/**
 * When a session's transcript first mentions `url`, as the epoch ms of the
 * mentioning line's timestamp, reading forward until the first mention or the
 * budget runs out. Undefined when the transcript never mentions it, is gone,
 * or the budget ran out first.
 */
export function findFirstTranscriptMentionAtMs(
  projectsDir: string,
  sessionId: string,
  url: string,
  budget: TranscriptReadBudget,
): number | undefined {
  const transcriptPath = findTranscriptPath(projectsDir, sessionId);
  if (transcriptPath === undefined) return undefined;
  let fileDescriptor: number | undefined;
  try {
    fileDescriptor = openSync(transcriptPath, "r");
    const chunk = Buffer.alloc(TRANSCRIPT_SEARCH_CHUNK_BYTES);
    let position = 0;
    let carried = "";
    while (budget.remainingBytes > 0) {
      const bytesRead = readSync(fileDescriptor, chunk, 0, Math.min(chunk.length, budget.remainingBytes), position);
      if (bytesRead === 0) break;
      position += bytesRead;
      budget.remainingBytes -= bytesRead;
      const lines = (carried + chunk.subarray(0, bytesRead).toString("utf-8")).split("\n");
      carried = lines.pop() ?? "";
      const mention = lines.find((line) => isMentionAt(line, url));
      if (mention !== undefined) {
        const timestamp = parseTranscriptLine(mention)?.timestamp;
        const mentionedAtMs = typeof timestamp === "string" ? Date.parse(timestamp) : Number.NaN;
        return Number.isNaN(mentionedAtMs) ? Number.MAX_SAFE_INTEGER : mentionedAtMs;
      }
    }
    return isMentionAt(carried, url) ? Number.MAX_SAFE_INTEGER : undefined;
  } catch {
    return undefined;
  } finally {
    if (fileDescriptor !== undefined) closeSync(fileDescriptor);
  }
}

/**
 * Whether a Claude session loads the Muggle MCP server: Claude lists its MCP
 * servers in the transcript as a session starts, and again where a resume
 * restarted it, so the transcript's two ends are read. False when the
 * transcript is gone.
 */
export function isMuggleMcpServerListed(projectsDir: string, sessionId: string): boolean {
  const transcriptPath = findTranscriptPath(projectsDir, sessionId);
  if (transcriptPath === undefined) return false;
  if (readFileHead(transcriptPath, MCP_SERVER_LISTING_SCAN_BYTES)?.includes(MUGGLE_MCP_SERVER_NAME)) return true;
  return (readFileTailLines(transcriptPath, MCP_SERVER_LISTING_SCAN_BYTES) ?? []).some((line) => line.includes(MUGGLE_MCP_SERVER_NAME));
}

/**
 * The working directory a Claude session ran in, read from its transcript, or
 * undefined when the transcript is gone. `claude --resume <id>` finds a session
 * only from inside its own project, so a resume has to start there.
 */
export function findClaudeSessionCwd(projectsDir: string, sessionId: string): string | undefined {
  const transcriptPath = findTranscriptPath(projectsDir, sessionId);
  if (transcriptPath === undefined) return undefined;
  const head = readFileHead(transcriptPath);
  return head === undefined ? undefined : cwdFromSessionHead(head);
}
