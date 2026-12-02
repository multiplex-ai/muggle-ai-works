import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { DETERMINISTIC_CASES_PATH_SEGMENTS, NEVER_BLOCK_PATTERN_IDS } from "./constants.js";
import type { CaseExpectation, CasePoll, DeterministicCase, PollStateLine, PrCommentFixture } from "./types.js";

const STATE_LINE_STRING_FIELDS = ["state", "head", "redCheckRuns", "mergeable", "unresolvedThreads"] as const;
const STATE_LINE_NUMBER_FIELDS = [
  "pendingChecks",
  "failedChecks",
  "behindBy",
  "latestReview",
  "latestComment",
  "latestConversation",
] as const;

function recordAt(parent: Record<string, unknown>, key: string, where: string): Record<string, unknown> {
  const candidate = parent[key];
  if (candidate === null || typeof candidate !== "object" || Array.isArray(candidate)) {
    throw new Error(`${where}: "${key}" must be an object`);
  }
  return candidate as Record<string, unknown>;
}

function stringAt(parent: Record<string, unknown>, key: string, where: string): string {
  const candidate = parent[key];
  if (typeof candidate !== "string") throw new Error(`${where}: "${key}" must be a string`);
  return candidate;
}

function stringListAt(parent: Record<string, unknown>, key: string, where: string): string[] {
  const candidate = parent[key] ?? [];
  if (!Array.isArray(candidate) || candidate.some((entry) => typeof entry !== "string")) {
    throw new Error(`${where}: "${key}" must be a list of strings`);
  }
  return candidate as string[];
}

function parseStateLine(raw: Record<string, unknown>, where: string): PollStateLine {
  const stateLine: Record<string, unknown> = {};
  for (const field of STATE_LINE_STRING_FIELDS) stateLine[field] = stringAt(raw, field, `${where}.stateLine`);
  for (const field of STATE_LINE_NUMBER_FIELDS) {
    if (!Number.isInteger(raw[field]) || (raw[field] as number) < 0) {
      throw new Error(`${where}.stateLine: "${field}" must be a non-negative integer`);
    }
    stateLine[field] = raw[field];
  }
  if (raw.baseTip !== undefined) stateLine.baseTip = stringAt(raw, "baseTip", `${where}.stateLine`);
  return stateLine as unknown as PollStateLine;
}

function parseComments(raw: Record<string, unknown>, key: string, where: string): PrCommentFixture[] {
  const candidate = raw[key];
  if (candidate === undefined) return [];
  if (!Array.isArray(candidate)) throw new Error(`${where}: "${key}" must be a list`);
  return candidate.map((entry, index) => {
    const commentWhere = `${where}.${key}[${index}]`;
    if (entry === null || typeof entry !== "object" || !Number.isInteger((entry as { id?: unknown }).id)) {
      throw new Error(`${commentWhere}: needs an integer "id"`);
    }
    stringAt(entry as Record<string, unknown>, "body", commentWhere);
    return entry as PrCommentFixture;
  });
}

function parsePoll(raw: Record<string, unknown>, pollWhere: string): CasePoll {
  const resetEpochSeconds = raw.rateLimitResetEpochSeconds;
  if (resetEpochSeconds !== undefined && !Number.isInteger(resetEpochSeconds)) {
    throw new Error(`${pollWhere}: "rateLimitResetEpochSeconds" must be an integer`);
  }
  return {
    stateLine: parseStateLine(recordAt(raw, "stateLine", pollWhere), pollWhere),
    rateLimited: raw.rateLimited === true,
    ...(resetEpochSeconds === undefined ? {} : { rateLimitResetEpochSeconds: resetEpochSeconds as number }),
    decisionComments: parseComments(raw, "decisionComments", pollWhere),
    conversationComments: parseComments(raw, "conversationComments", pollWhere),
  };
}

function parsePriorPolls(raw: unknown, where: string): CasePoll[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new Error(`${where}: "priorPolls" must be a list`);
  return raw.map((entry, index) => {
    const pollWhere = `${where}.priorPolls[${index}]`;
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) throw new Error(`${pollWhere}: must be an object`);
    return parsePoll(entry as Record<string, unknown>, pollWhere);
  });
}

function parseExpectation(raw: Record<string, unknown>, where: string): CaseExpectation {
  const expectWhere = `${where}.expect`;
  return {
    wake: stringAt(raw, "wake", expectWhere),
    eventIncludes: stringListAt(raw, "eventIncludes", expectWhere),
    drainIncludes: stringListAt(raw, "drainIncludes", expectWhere),
    dueIncludes: stringListAt(raw, "dueIncludes", expectWhere),
    eventExcludes: stringListAt(raw, "eventExcludes", expectWhere),
    dueExcludes: stringListAt(raw, "dueExcludes", expectWhere),
    fetchLogIncludes: stringListAt(raw, "fetchLogIncludes", expectWhere),
  };
}

function parseWatermark(raw: Record<string, unknown>, where: string): Record<string, string> {
  const watermark: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(key)) throw new Error(`${where}.watermark: "${key}" is not a watermark key`);
    if (typeof value !== "string" && typeof value !== "number") throw new Error(`${where}.watermark: "${key}" must be a string or number`);
    watermark[key] = String(value);
  }
  return watermark;
}

/**
 * One case from its parsed JSON, checked against the deterministic case schema.
 *
 * @throws When a required field is missing or mistyped, or the pattern is not an inventory id.
 */
export function parseDeterministicCase(raw: unknown, sourcePath: string): DeterministicCase {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${sourcePath}: a case must be an object`);
  const caseRecord = raw as Record<string, unknown>;
  const id = stringAt(caseRecord, "id", sourcePath);
  const where = `${sourcePath} (${id})`;
  const pattern = stringAt(caseRecord, "pattern", where);
  if (!NEVER_BLOCK_PATTERN_IDS.includes(pattern)) throw new Error(`${where}: "${pattern}" is not an inventory pattern id`);
  return {
    id: id,
    pattern: pattern,
    description: typeof caseRecord.description === "string" ? caseRecord.description : "",
    lastSeen: caseRecord.lastSeen === undefined ? {} : recordAt(caseRecord, "lastSeen", where),
    watermark: caseRecord.watermark === undefined ? {} : parseWatermark(recordAt(caseRecord, "watermark", where), where),
    priorPolls: parsePriorPolls(caseRecord.priorPolls, where),
    poll: parsePoll(recordAt(caseRecord, "poll", where), `${where}.poll`),
    expect: parseExpectation(recordAt(caseRecord, "expect", where), where),
  };
}

/**
 * Every deterministic case under a brain checkout, sorted by file name, or only
 * the one `caseId` names.
 *
 * @throws When the directory is missing, a file does not parse, or `caseId` matches no case.
 */
export function loadDeterministicCases(brainDir: string, caseId?: string): DeterministicCase[] {
  const casesDir = join(brainDir, ...DETERMINISTIC_CASES_PATH_SEGMENTS);
  if (!existsSync(casesDir)) throw new Error(`no deterministic cases at ${casesDir}`);
  const cases = readdirSync(casesDir)
    .filter((fileName) => fileName.endsWith(".json"))
    .sort()
    .map((fileName) => {
      const sourcePath = join(casesDir, fileName);
      return parseDeterministicCase(JSON.parse(readFileSync(sourcePath, "utf8")) as unknown, sourcePath);
    });
  if (caseId === undefined) return cases;
  const selected = cases.filter((deterministicCase) => deterministicCase.id === caseId);
  if (selected.length === 0) throw new Error(`no deterministic case with id "${caseId}" in ${casesDir}`);
  return selected;
}
