import { existsSync, readdirSync, readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { MUGGLE_DO_SESSIONS_PATH_SEGMENTS } from "../pr-watch/constants.js";
import { userAuthoredTextsContaining } from "../transcript/userTurns.js";
import { PreferenceValue } from "../../packages/mcps/src/shared/preferences-types.js";
import {
  BUILD_HOLD_INSTRUCTION,
  BUILD_HOLD_PHRASE_PREFIX,
  BUILD_STARTED_MARKER,
  DESIGN_PR_TITLE_PREFIX,
  LEDGER_PR_NUMBER_PATTERNS,
  LEDGER_PR_URL_PATTERN,
  MERGED_PR_STATE,
  MUGGLE_DO_CHATS_PATH_SEGMENTS,
  SLOT_ITERATIONS_DIR_NAME,
  SLOT_STATE_FILE_NAME,
} from "./constants.js";
import {
  BuildAfterDesignAction,
  BuildNotStartedReason,
  type BuildAfterDesignDecision,
  type GuardrailState,
  type LedgerDesignBuild,
  type LedgerDesignRecord,
  type OwedDesignBuild,
} from "./types.js";

function isRecord(candidate: unknown): candidate is Record<string, unknown> {
  return typeof candidate === "object" && candidate !== null && !Array.isArray(candidate);
}

/** The records of `sessionId`'s chat ledger; an absent or unreadable ledger has none. */
export function readChatLedger(sessionId: string, chatsDirOverride?: string): LedgerDesignRecord[] {
  const chatsDir = chatsDirOverride ?? join(homedir(), ...MUGGLE_DO_CHATS_PATH_SEGMENTS);
  try {
    const ledger: unknown = JSON.parse(readFileSync(join(chatsDir, `${sessionId}.json`), "utf-8"));
    return Array.isArray(ledger) ? ledger.filter(isRecord) : [];
  } catch {
    return [];
  }
}

// `pr` is `<owner>/<repo>#<n>` beside the URL, as a string or an object of the two, so every string in it is read.
function prReferenceTexts(record: LedgerDesignRecord): string[] {
  const references = [record.prUrl, ...(isRecord(record.pr) ? Object.values(record.pr) : [record.pr])];
  return references.filter((reference): reference is string => typeof reference === "string");
}

function prNumberIn(referenceTexts: string[]): number | undefined {
  for (const pattern of LEDGER_PR_NUMBER_PATTERNS) {
    for (const referenceText of referenceTexts) {
      const numberMatch = referenceText.match(pattern);
      if (numberMatch) return Number(numberMatch[1]);
    }
  }
  return undefined;
}

/** Whether a ledger record is a merged PR carrying a design spec: flagged by cleanup, or titled as a design PR. */
export function isMergedDesignRecord(record: LedgerDesignRecord): boolean {
  if (String(record.state ?? "").toLowerCase() !== MERGED_PR_STATE) return false;
  if (record.designSpec === true) return true;
  return typeof record.title === "string" && record.title.trimStart().startsWith(DESIGN_PR_TITLE_PREFIX);
}

// An owner's answer, or the watch expiring, settled the build under `ask`; an `always` gate set later owes nothing for it.
function isBuildSettledNotStarted(build: LedgerDesignBuild): boolean {
  return Object.values(BuildNotStartedReason).some((reason) => reason === build.notStarted);
}

function isBuildSlotPastDesign(sessionsDir: string, buildSlug: string): boolean {
  const iterationsDir = join(sessionsDir, buildSlug, SLOT_ITERATIONS_DIR_NAME);
  try {
    return readdirSync(iterationsDir).some((iterationFile) =>
      BUILD_STARTED_MARKER.test(readFileSync(join(iterationsDir, iterationFile), "utf-8")),
    );
  } catch {
    return false;
  }
}

/** The `muggle-do` arguments that start one spec's build: a resume when its build slot exists, else a forward cycle. */
export function buildDispatchArguments(prUrl: string, build: LedgerDesignBuild, sessionsDir: string): string {
  const buildSlug = build.buildSlug ?? "<build-slug>";
  if (build.buildSlug && existsSync(join(sessionsDir, build.buildSlug, SLOT_STATE_FILE_NAME))) {
    return `resume slug=${build.buildSlug}`;
  }
  return `build design ${prUrl} spec=${build.spec ?? "<spec path>"} slug=${buildSlug}`;
}

/**
 * The builds the merged design specs in a chat's ledger owe: every listed build with no `startedAt` and no `notStarted`
 * whose build slot records no `Stage 3 done`, or the whole PR when its record lists no builds at all.
 *
 * `sessionsDirOverride` points the slot reads at a throwaway tree for tests.
 */
export function findOwedDesignBuilds(records: LedgerDesignRecord[], sessionsDirOverride?: string): OwedDesignBuild[] {
  const sessionsDir = sessionsDirOverride ?? join(homedir(), ...MUGGLE_DO_SESSIONS_PATH_SEGMENTS);
  return records.filter(isMergedDesignRecord).flatMap((record) => {
    const referenceTexts = prReferenceTexts(record);
    const prNumber = prNumberIn(referenceTexts);
    if (prNumber === undefined) return [];
    const prUrl = referenceTexts.map((referenceText) => referenceText.match(LEDGER_PR_URL_PATTERN)?.[0]).find(Boolean)
      ?? referenceTexts[0];
    const listedBuilds = Array.isArray(record.designBuilds) ? record.designBuilds.filter(isRecord) : [];
    const builds: LedgerDesignBuild[] = listedBuilds.length > 0 ? listedBuilds : [{}];
    return builds
      .filter((build) => !(typeof build.startedAt === "string" && build.startedAt !== ""))
      .filter((build) => !isBuildSettledNotStarted(build))
      .filter((build) => !(typeof build.buildSlug === "string" && isBuildSlotPastDesign(sessionsDir, build.buildSlug)))
      .map((build) => ({
        prUrl: prUrl,
        prNumber: prNumber,
        spec: typeof build.spec === "string" ? build.spec : undefined,
        buildSlug: typeof build.buildSlug === "string" ? build.buildSlug : undefined,
        dispatchArguments: buildDispatchArguments(prUrl, build, sessionsDir),
      }));
  });
}

/** The PR numbers the user held in a turn they typed themselves: each `HOLD BUILD #<n>` in one. */
export function heldBuildPrNumbersIn(transcriptJsonl: string): number[] {
  const heldPrNumbers = new Set<number>();
  for (const userText of userAuthoredTextsContaining(transcriptJsonl, BUILD_HOLD_PHRASE_PREFIX)) {
    for (const hold of userText.matchAll(BUILD_HOLD_INSTRUCTION)) heldPrNumbers.add(Number(hold[1]));
  }
  return [...heldPrNumbers];
}

/** The state's recorded build holds plus `heldPrNumbers`, returning the same reference when none is new. */
export function applyBuildHolds(state: GuardrailState, heldPrNumbers: number[]): GuardrailState {
  const recorded = state.buildHeldPrNumbers ?? [];
  const newlyHeld = heldPrNumbers.filter((prNumber) => !recorded.includes(prNumber));
  if (newlyHeld.length === 0) return state;
  return { ...state, buildHeldPrNumbers: [...recorded, ...newlyHeld] };
}

/**
 * Decide what the Stop hook does about merged design specs whose build never started.
 *
 * Pure: the caller reads the ledger and records holds first.
 * - `None`  — the gate resolves to `ask` or `never`, nothing is owed, or every owed build is on a held PR.
 * - `Block` — a build `always` owes never started; force the turn on.
 *
 * No release after N blocks, like the watcher follow-through gate: a budget the session can wait out is the same
 * stall the gate exists to end.
 */
export function buildAfterDesignDecision(
  state: GuardrailState,
  owedBuilds: OwedDesignBuild[],
  autoBuildAfterDesign: string | undefined,
): BuildAfterDesignDecision {
  const blockCount = state.buildAfterDesignBlockCount ?? 0;
  const isGateAlways = (autoBuildAfterDesign ?? PreferenceValue.Always) === PreferenceValue.Always;
  const heldPrNumbers = state.buildHeldPrNumbers ?? [];
  const owed = isGateAlways ? owedBuilds.filter((build) => !heldPrNumbers.includes(build.prNumber)) : [];
  if (owed.length === 0) return { action: BuildAfterDesignAction.None, blockCount: blockCount, owed: owed };
  return { action: BuildAfterDesignAction.Block, blockCount: blockCount + 1, owed: owed };
}
