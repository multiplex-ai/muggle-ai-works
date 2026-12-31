/**
 * One artifact check: folds the session's touches into its artifacts, judges each changed one against its taste,
 * records the outcomes, settles the open violations, and decides whether they hold the agent.
 */

import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";

import { HostId } from "../../packages/mcps/src/shared/hosts/types.js";
import { TasteApplicationOutcome } from "../../packages/mcps/src/shared/taste-profile/effect/types.js";
import { readTasteCustomDisciplineFile } from "../../packages/mcps/src/shared/taste-profile/taste-custom-discipline-store.js";
import { readStoredTaste } from "../../packages/mcps/src/shared/taste-profile/taste-profile-store.js";
import { TasteDiscipline, type ITasteCustomDiscipline, type TasteDisciplineId } from "../../packages/mcps/src/shared/taste-profile/types.js";
import { hasModelCallLeft, recordModelCall } from "../taste-capture/model-call-ceiling.js";
import { readAgentTextSinceLastPrompt } from "./agent-text.js";
import { readJudgedArtifact } from "./artifact-content.js";
import {
  dedupeTasteArtifactEvents,
  listEventTouches,
  listIgnoredTouchRefs,
  listUnjudgedChangeSetEvents,
  mergeTasteArtifactTouches,
} from "./artifact-fold.js";
import {
  acquireTasteCheckLock,
  readTasteCheckEvents,
  readTasteCheckLedger,
  releaseTasteCheckLock,
  setTasteCheckMarker,
  writeTasteCheckLedger,
} from "./check-ledger-store.js";
import { applyConfirmAnswer, buildConfirmCallInput, buildJudgeCallInput, planJudgeCall, validateJudgeAnswer } from "./check-judge.js";
import { getTasteCheckModelCallLedgerPath, getTasteCheckRunDir, getTasteCheckSessionPaths } from "./check-paths.js";
import { recordKeptTasteViolations, recordTasteCheckFindings } from "./check-recording.js";
import { listCustomDisciplinesHoldingRows, listJudgeableTasteRows, selectBatchRows } from "./check-rows.js";
import { parseKeptViolations, renderTasteCheckText } from "./check-text.js";
import {
  TASTE_CHECK_CALL_TIMEOUT_MS,
  TASTE_CHECK_CONFIRM_OUTPUT_SCHEMA,
  TASTE_CHECK_CONFIRM_SYSTEM_PROMPT,
  TASTE_CHECK_FRAMES_DIR_NAME,
  TASTE_CHECK_JUDGE_OUTPUT_SCHEMA,
  TASTE_CHECK_JUDGE_SYSTEM_PROMPT,
  TASTE_CHECK_KIND_ONLY_DISCIPLINES,
  TASTE_CHECK_LOCK_POLL_MS,
  TASTE_CHECK_LOCK_WAIT_MS,
  TASTE_CHECK_MAX_BLOCKS,
  TASTE_CHECK_MAX_CALLS_PER_DAY,
  TASTE_CHECK_QUIET_PERIOD_SECONDS,
  TASTE_CHECK_STORED_TEXT_MAX_CHARACTERS,
  TASTE_CHECK_UNCHECKED_NOTES,
  TASTE_FINDING_ID_HEX_LENGTH,
  TASTE_FINDING_ID_PREFIX,
} from "./constants.js";
import {
  TasteArtifactMedium,
  TasteArtifactReadSkip,
  TasteCheckTrigger,
  type ITasteCheckBatch,
  type ITasteCheckDeps,
  type ITasteCheckFinding,
  type ITasteCheckLedger,
  type ITasteCheckOutcome,
  type ITasteCheckRequest,
  type ITasteCheckRow,
  type ITasteCheckSessionPaths,
  type ITasteJudgedArtifact,
  type ITasteJudgeFinding,
} from "./types.js";

function waitSync(milliseconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

/**
 * Take the session's lock, waiting a bounded time for a check already running.
 * @param sessionPaths - The session's check files.
 * @param deps - The clock.
 * @returns True when held.
 */
export function waitForTasteCheckLock(sessionPaths: ITasteCheckSessionPaths, deps: Pick<ITasteCheckDeps, "nowMs">): boolean {
  const deadlineMs = deps.nowMs() + TASTE_CHECK_LOCK_WAIT_MS;
  for (;;) {
    if (acquireTasteCheckLock(sessionPaths, deps.nowMs())) return true;
    if (deps.nowMs() >= deadlineMs) return false;
    waitSync(TASTE_CHECK_LOCK_POLL_MS);
  }
}

/**
 * The id of a row's finding on an artifact; a re-check of the same row on the same artifact keeps it.
 * @param artifactRef - The artifact.
 * @param preferenceId - The row.
 * @returns `tf_` plus 8 lowercase hex characters.
 */
export function toTasteFindingId(artifactRef: string, preferenceId: string): string {
  const digest = createHash("sha1").update(`${artifactRef}\n${preferenceId}`).digest("hex");
  return `${TASTE_FINDING_ID_PREFIX}${digest.slice(0, TASTE_FINDING_ID_HEX_LENGTH)}`;
}

function emptyOutcome(uncheckedNotes: string[]): ITasteCheckOutcome {
  return {
    isHolding: false,
    holdText: "",
    standingViolations: [],
    advisoryFindings: [],
    judgedArtifactCount: 0,
    fixedCount: 0,
    keptCount: 0,
    uncheckedNotes: uncheckedNotes,
    blockCount: 0,
  };
}

function foldJournal(ledger: ITasteCheckLedger, sessionPaths: ITasteCheckSessionPaths, request: ITasteCheckRequest, deps: ITasteCheckDeps): ITasteCheckLedger {
  const journal = readTasteCheckEvents(sessionPaths, ledger.eventsOffset);
  const nowSeconds = Math.floor(deps.nowMs() / 1_000);
  const changeSetCwd = ledger.cwd ?? request.cwd;
  // Codex's edits raise no event, so a check it runs reads the change set the gate has not journaled yet.
  const changeSetEvents =
    request.host === HostId.Codex && changeSetCwd ? listUnjudgedChangeSetEvents(ledger, changeSetCwd, deps.runCommand, deps.dataDir) : [];
  const events = dedupeTasteArtifactEvents([...journal.events, ...changeSetEvents, ...(request.namedEvents ?? [])]).map((event) => ({
    ...event,
    // A shell without a clock journals 0; the check's own time stands in.
    at: event.at > 0 ? event.at : nowSeconds,
  }));
  const touches = events.flatMap((event) => listEventTouches(event, deps.dataDir));
  const ignoredRefs = listIgnoredTouchRefs(touches, deps.runCommand);
  const cwd = ledger.cwd ?? request.cwd ?? events.find((event) => event.cwd)?.cwd;
  return {
    ...ledger,
    ...(cwd === undefined ? {} : { cwd: cwd }),
    artifacts: mergeTasteArtifactTouches(ledger.artifacts, touches.filter((touch) => !ignoredRefs.has(touch.artifactRef))),
    eventsOffset: journal.endOffset,
  };
}

/**
 * Take the violations the agent kept, from the tool or from its report's `Kept` lines, off the open list and record
 * why on their applications.
 * @param ledger - The ledger.
 * @param request - The check's request, with the agent's closing text or transcript.
 * @param deps - The machine.
 * @returns The ledger without the kept violations, and how many were kept.
 */
export function applyKeptViolations(
  ledger: ITasteCheckLedger,
  request: ITasteCheckRequest,
  deps: ITasteCheckDeps,
): { ledger: ITasteCheckLedger; keptCount: number } {
  const openViolationIds = new Set(ledger.openFindings.filter((finding) => !finding.isAdvisory).map((finding) => finding.findingId));
  if (openViolationIds.size === 0) return { ledger: ledger, keptCount: 0 };
  const agentText = request.lastAssistantMessage ?? (request.transcriptPath ? readAgentTextSinceLastPrompt(request.transcriptPath) : "");
  const keptViolations = [...(request.keptViolations ?? []), ...parseKeptViolations(agentText, openViolationIds)].filter((kept) =>
    openViolationIds.has(kept.findingId),
  );
  const keptById = new Map(keptViolations.map((kept) => [kept.findingId, kept]));
  if (keptById.size === 0) return { ledger: ledger, keptCount: 0 };
  const keptFindings = ledger.openFindings.flatMap((finding) => {
    const keptViolation = keptById.get(finding.findingId);
    return keptViolation ? [{ finding: finding, keptViolation: keptViolation }] : [];
  });
  recordKeptTasteViolations(keptFindings, new Date(deps.nowMs()).toISOString(), deps.dataDir);
  return {
    ledger: { ...ledger, openFindings: ledger.openFindings.filter((finding) => !keptById.has(finding.findingId)) },
    keptCount: keptFindings.length,
  };
}

function askWithinCeiling(deps: ITasteCheckDeps, query: Parameters<ITasteCheckDeps["askJudge"]>[0]): unknown[] | undefined | "ceiling" {
  const callLedgerPath = getTasteCheckModelCallLedgerPath(deps.dataDir);
  if (!hasModelCallLeft(callLedgerPath, deps.nowMs(), TASTE_CHECK_MAX_CALLS_PER_DAY)) return "ceiling";
  recordModelCall(callLedgerPath, deps.nowMs());
  return deps.askJudge(query);
}

function describeBatch(batch: ITasteCheckBatch, artifacts: readonly ITasteJudgedArtifact[], note: string): string {
  const refs = artifacts.map((artifact) => path.basename(artifact.record.artifactRef)).join(", ");
  return `${batch.disciplineId} (${refs}): ${note}`;
}

/** Judges one discipline's batch; returns its settled findings and the artifacts judged, or a note when skipped. */
function judgeBatch(
  batch: ITasteCheckBatch,
  deps: ITasteCheckDeps,
  runDir: string,
): { findings: ITasteJudgeFinding[]; judgedArtifacts: ITasteJudgedArtifact[]; deferredCount: number; uncheckedNotes: string[] } {
  const plan = planJudgeCall(batch.artifacts);
  const judgeInput = buildJudgeCallInput(batch, plan.artifacts);
  const judgeQuery = {
    systemPrompt: TASTE_CHECK_JUDGE_SYSTEM_PROMPT,
    outputSchema: TASTE_CHECK_JUDGE_OUTPUT_SCHEMA,
    answerKey: "artifacts",
    input: judgeInput.input,
    images: judgeInput.images,
    runDir: runDir,
    timeoutMs: TASTE_CHECK_CALL_TIMEOUT_MS,
  };
  const judgeAnswer = askWithinCeiling(deps, judgeQuery);
  if (judgeAnswer === "ceiling" || judgeAnswer === undefined) {
    const note = judgeAnswer === "ceiling" ? TASTE_CHECK_UNCHECKED_NOTES.ceiling : TASTE_CHECK_UNCHECKED_NOTES.failedCall;
    return { findings: [], judgedArtifacts: [], deferredCount: batch.artifacts.length, uncheckedNotes: [describeBatch(batch, batch.artifacts, note)] };
  }
  const judgedFindings = validateJudgeAnswer(judgeAnswer, batch, plan.artifacts);
  const violations = judgedFindings.filter((finding) => finding.outcome === TasteApplicationOutcome.Violated);
  const otherFindings = judgedFindings.filter((finding) => finding.outcome !== TasteApplicationOutcome.Violated);
  const deferredCount = plan.deferredArtifacts.length;
  if (violations.length === 0) return { findings: otherFindings, judgedArtifacts: plan.artifacts, deferredCount: deferredCount, uncheckedNotes: [] };
  const rowsById = new Map(batch.rows.map((row) => [row.preferenceId, row]));
  const confirmInput = buildConfirmCallInput(violations, rowsById, plan.artifacts);
  const confirmAnswer = askWithinCeiling(deps, {
    ...judgeQuery,
    systemPrompt: TASTE_CHECK_CONFIRM_SYSTEM_PROMPT,
    outputSchema: TASTE_CHECK_CONFIRM_OUTPUT_SCHEMA,
    answerKey: "confirmations",
    input: confirmInput.input,
    images: confirmInput.images,
  });
  if (confirmAnswer === "ceiling" || confirmAnswer === undefined) {
    // Unconfirmed violations are neither reported nor recorded; the rest of the judgment stands.
    const note = confirmAnswer === "ceiling" ? TASTE_CHECK_UNCHECKED_NOTES.ceiling : TASTE_CHECK_UNCHECKED_NOTES.failedConfirm;
    return { findings: otherFindings, judgedArtifacts: plan.artifacts, deferredCount: deferredCount, uncheckedNotes: [describeBatch(batch, plan.artifacts, note)] };
  }
  return {
    findings: [...otherFindings, ...applyConfirmAnswer(violations, confirmAnswer)],
    judgedArtifacts: plan.artifacts,
    deferredCount: deferredCount,
    uncheckedNotes: [],
  };
}

function toCheckFinding(judgeFinding: ITasteJudgeFinding, artifact: ITasteJudgedArtifact, row: ITasteCheckRow | undefined, judgedAt: string): ITasteCheckFinding {
  return {
    findingId: toTasteFindingId(judgeFinding.artifactRef, judgeFinding.preferenceId),
    artifactRef: judgeFinding.artifactRef,
    preferenceId: judgeFinding.preferenceId,
    disciplineId: judgeFinding.disciplineId,
    outcome: judgeFinding.outcome,
    shows: judgeFinding.shows,
    statement: row?.statement ?? "",
    contentHash: artifact.contentHash,
    isAdvisory: artifact.record.medium === TasteArtifactMedium.Screens,
    judgedAt: judgedAt,
  };
}

/**
 * The open findings after an artifact's re-check: a row violated again stands under its new judgment, one the
 * changed part could not show stands as it was, any other is fixed.
 * @param openFindings - The open findings before.
 * @param artifact - The artifact judged.
 * @param newFindings - Its new findings.
 * @returns The artifact's open findings and how many violations were fixed.
 */
export function settleArtifactFindings(
  openFindings: readonly ITasteCheckFinding[],
  artifact: ITasteJudgedArtifact,
  newFindings: readonly ITasteCheckFinding[],
): { openFindings: ITasteCheckFinding[]; fixedCount: number } {
  const newByPreferenceId = new Map(newFindings.map((finding) => [finding.preferenceId, finding]));
  let fixedCount = 0;
  const carriedFindings = openFindings.filter((previous) => {
    const renewed = newByPreferenceId.get(previous.preferenceId);
    if (renewed?.outcome === TasteApplicationOutcome.Violated) return false;
    const isUnshown = !renewed || renewed.outcome === TasteApplicationOutcome.NotObservable;
    if (isUnshown && artifact.isChangedPartOnly) return true;
    if (!previous.isAdvisory) fixedCount += 1;
    return false;
  });
  return {
    openFindings: [...carriedFindings, ...newFindings.filter((finding) => finding.outcome === TasteApplicationOutcome.Violated)],
    fixedCount: fixedCount,
  };
}

function isQuietEnough(lastTouchedAt: string, nowMs: number): boolean {
  return Date.parse(lastTouchedAt) <= nowMs - TASTE_CHECK_QUIET_PERIOD_SECONDS * 1_000;
}

function writeMarkers(
  sessionPaths: ITasteCheckSessionPaths,
  ledger: ITasteCheckLedger,
  checkText: string,
  request: ITasteCheckRequest,
  nowMs: number,
  deferredCount: number,
): void {
  // An artifact a bound, a ceiling, a wait or a failed call left unjudged keeps the next turn end's check due.
  if (deferredCount > 0) setTasteCheckMarker(sessionPaths.pendingPath, true);
  const hasStanding = ledger.openFindings.some((finding) => !finding.isAdvisory);
  if (hasStanding) {
    fs.writeFileSync(sessionPaths.holdingPath, checkText, "utf-8");
  } else {
    setTasteCheckMarker(sessionPaths.holdingPath, false);
  }
  if (checkText && request.trigger !== TasteCheckTrigger.OnDemand) {
    fs.writeFileSync(sessionPaths.undeliveredPath, checkText, "utf-8");
  }
  const unjudgedTouchTimes = Object.values(ledger.artifacts)
    .filter((record) => !record.checkedAt || Date.parse(record.lastTouchedAt) > Date.parse(record.checkedAt))
    .map((record) => Date.parse(record.lastTouchedAt));
  if (unjudgedTouchTimes.length === 0) {
    setTasteCheckMarker(sessionPaths.quietDuePath, false);
    return;
  }
  const dueAtSeconds = Math.max(
    Math.floor(Math.min(...unjudgedTouchTimes) / 1_000) + TASTE_CHECK_QUIET_PERIOD_SECONDS,
    Math.floor(nowMs / 1_000) + TASTE_CHECK_QUIET_PERIOD_SECONDS,
  );
  fs.writeFileSync(sessionPaths.quietDuePath, String(dueAtSeconds), "utf-8");
}

function judgeChangedArtifacts(
  ledger: ITasteCheckLedger,
  request: ITasteCheckRequest,
  deps: ITasteCheckDeps,
): {
  ledger: ITasteCheckLedger;
  judgedArtifactCount: number;
  fixedCount: number;
  deferredCount: number;
  uncheckedNotes: string[];
  customDisciplines: ITasteCustomDiscipline[];
} {
  const nowMs = deps.nowMs();
  const runDir = getTasteCheckRunDir(deps.dataDir);
  fs.mkdirSync(runDir, { recursive: true });
  const framesDir = path.join(runDir, TASTE_CHECK_FRAMES_DIR_NAME);
  const artifacts = { ...ledger.artifacts };
  let openFindings = [...ledger.openFindings];
  const uncheckedNotes: string[] = [];
  const candidates: ITasteJudgedArtifact[] = [];
  for (const record of Object.values(artifacts)) {
    if (request.trigger === TasteCheckTrigger.QuietPeriod && !isQuietEnough(record.lastTouchedAt, nowMs)) continue;
    const readOutcome = readJudgedArtifact(record, deps.dataDir, framesDir, deps.runCommand);
    if (readOutcome === TasteArtifactReadSkip.Gone) {
      delete artifacts[record.artifactRef];
      openFindings = openFindings.filter((finding) => finding.artifactRef !== record.artifactRef);
    } else if (readOutcome === TasteArtifactReadSkip.FramesUnavailable) {
      uncheckedNotes.push(`${path.basename(record.artifactRef)}: ${TASTE_CHECK_UNCHECKED_NOTES.frames}`);
    } else if (typeof readOutcome !== "string") {
      candidates.push(readOutcome);
    }
  }
  const customDisciplines = readTasteCustomDisciplineFile(deps.dataDir).customDisciplines;
  if (candidates.length === 0) {
    return {
      ledger: { ...ledger, artifacts: artifacts, openFindings: openFindings },
      judgedArtifactCount: 0,
      fixedCount: 0,
      deferredCount: 0,
      uncheckedNotes: uncheckedNotes,
      customDisciplines: customDisciplines,
    };
  }
  if (deps.isUsageNearLimit(nowMs)) {
    uncheckedNotes.push(`${candidates.length} artifact${candidates.length === 1 ? "" : "s"}: ${TASTE_CHECK_UNCHECKED_NOTES.usage}`);
    return {
      ledger: { ...ledger, artifacts: artifacts, openFindings: openFindings },
      judgedArtifactCount: 0,
      fixedCount: 0,
      deferredCount: candidates.length,
      uncheckedNotes: uncheckedNotes,
      customDisciplines: customDisciplines,
    };
  }
  const projectId = ledger.cwd ? deps.resolveProjectId(ledger.cwd) : undefined;
  const judgeableRows = listJudgeableTasteRows(readStoredTaste(deps.dataDir), projectId);
  const candidatesByDiscipline = new Map<TasteDisciplineId, ITasteJudgedArtifact[]>();
  for (const candidate of candidates) {
    candidatesByDiscipline.set(candidate.record.disciplineId, [...(candidatesByDiscipline.get(candidate.record.disciplineId) ?? []), candidate]);
  }
  const judgedAt = new Date(nowMs).toISOString();
  let judgedArtifactCount = 0;
  let fixedCount = 0;
  let deferredCount = 0;
  const recordedFindings: ITasteCheckFinding[] = [];
  const markJudged = (artifact: ITasteJudgedArtifact): void => {
    const textForNextCheck = artifact.record.publishedText ?? (artifact.record.medium === TasteArtifactMedium.Text ? readTextQuietly(artifact.record.artifactRef) : undefined);
    artifacts[artifact.record.artifactRef] = {
      ...artifact.record,
      checkedContentHash: artifact.contentHash,
      checkedAt: judgedAt,
      ...(textForNextCheck === undefined ? {} : { checkedText: textForNextCheck.slice(0, TASTE_CHECK_STORED_TEXT_MAX_CHARACTERS) }),
    };
  };
  for (const [disciplineId, disciplineCandidates] of candidatesByDiscipline) {
    const isKindOnly = TASTE_CHECK_KIND_ONLY_DISCIPLINES.includes(disciplineId as TasteDiscipline);
    const rows = selectBatchRows(judgeableRows, disciplineId, isKindOnly ? [] : customDisciplines);
    if (rows.length === 0) {
      disciplineCandidates.forEach(markJudged);
      continue;
    }
    const batch: ITasteCheckBatch = {
      disciplineId: disciplineId,
      artifacts: disciplineCandidates,
      rows: rows,
      customDisciplines: isKindOnly ? [] : listCustomDisciplinesHoldingRows(rows, customDisciplines),
    };
    const batchOutcome = judgeBatch(batch, deps, runDir);
    uncheckedNotes.push(...batchOutcome.uncheckedNotes);
    deferredCount += batchOutcome.deferredCount;
    const rowsById = new Map(rows.map((row) => [row.preferenceId, row]));
    for (const artifact of batchOutcome.judgedArtifacts) {
      const artifactFindings = batchOutcome.findings
        .filter((finding) => finding.artifactRef === artifact.record.artifactRef)
        .map((finding) => toCheckFinding(finding, artifact, rowsById.get(finding.preferenceId), judgedAt));
      const settled = settleArtifactFindings(
        openFindings.filter((finding) => finding.artifactRef === artifact.record.artifactRef),
        artifact,
        artifactFindings,
      );
      openFindings = [...openFindings.filter((finding) => finding.artifactRef !== artifact.record.artifactRef), ...settled.openFindings];
      fixedCount += settled.fixedCount;
      recordedFindings.push(...artifactFindings);
      markJudged(artifact);
      judgedArtifactCount += 1;
    }
  }
  recordTasteCheckFindings(recordedFindings, deps.dataDir);
  return {
    ledger: { ...ledger, artifacts: artifacts, openFindings: openFindings },
    judgedArtifactCount: judgedArtifactCount,
    fixedCount: fixedCount,
    deferredCount: deferredCount,
    uncheckedNotes: uncheckedNotes,
    customDisciplines: customDisciplines,
  };
}

function readTextQuietly(filePath: string): string | undefined {
  try {
    return fs.readFileSync(filePath, "utf-8");
  } catch {
    return undefined;
  }
}

/**
 * Whether standing violations hold the agent, and the block budget after this check. A turn end counts a block; a
 * violation not held before starts a new batch with a fresh budget; past the budget the hold releases and the
 * violations leave the open list, recorded as violated.
 * @param ledger - The ledger after judging.
 * @param trigger - What started the check.
 * @returns The ledger with its budget, and the block count the text reports.
 */
export function decideTasteCheckHold(ledger: ITasteCheckLedger, trigger: TasteCheckTrigger): { ledger: ITasteCheckLedger; blockCount: number } {
  const standingIds = ledger.openFindings.filter((finding) => !finding.isAdvisory).map((finding) => finding.findingId);
  if (standingIds.length === 0) return { ledger: { ...ledger, blockCount: 0, heldFindingIds: [] }, blockCount: 0 };
  const isNewBatch = standingIds.some((findingId) => !ledger.heldFindingIds.includes(findingId));
  const priorBlockCount = isNewBatch ? 0 : ledger.blockCount;
  const heldFindingIds = isNewBatch ? standingIds : ledger.heldFindingIds;
  if (trigger !== TasteCheckTrigger.TurnEnd) {
    return { ledger: { ...ledger, blockCount: priorBlockCount, heldFindingIds: heldFindingIds }, blockCount: 0 };
  }
  if (priorBlockCount >= TASTE_CHECK_MAX_BLOCKS) {
    const releasedIds = new Set(standingIds);
    return {
      ledger: { ...ledger, blockCount: 0, heldFindingIds: [], openFindings: ledger.openFindings.filter((finding) => !releasedIds.has(finding.findingId)) },
      blockCount: 0,
    };
  }
  return { ledger: { ...ledger, blockCount: priorBlockCount + 1, heldFindingIds: heldFindingIds }, blockCount: priorBlockCount + 1 };
}

/**
 * Run one check for a session: fold its touches, judge what changed, record the outcomes and settle what holds.
 * @param request - What started the check.
 * @param deps - The machine.
 * @returns What the check ended with.
 */
export function runTasteCheck(request: ITasteCheckRequest, deps: ITasteCheckDeps): ITasteCheckOutcome {
  const sessionPaths = getTasteCheckSessionPaths(deps.dataDir, request.sessionId);
  if (!waitForTasteCheckLock(sessionPaths, deps)) return emptyOutcome([TASTE_CHECK_UNCHECKED_NOTES.busy]);
  try {
    const nowIso = new Date(deps.nowMs()).toISOString();
    // Cleared before the journal is read, so a touch journaled meanwhile marks the next check due.
    setTasteCheckMarker(sessionPaths.pendingPath, false);
    const foldedLedger = foldJournal(readTasteCheckLedger(sessionPaths, request.sessionId, nowIso), sessionPaths, request, deps);
    const kept = applyKeptViolations(foldedLedger, request, deps);
    const judged = judgeChangedArtifacts(kept.ledger, request, deps);
    const held = decideTasteCheckHold(judged.ledger, request.trigger);
    const standingViolations = held.ledger.openFindings.filter((finding) => !finding.isAdvisory);
    const advisoryFindings = held.ledger.openFindings.filter((finding) => finding.isAdvisory);
    const uncheckedNotes = [...new Set(judged.uncheckedNotes)];
    const checkText = renderTasteCheckText({
      standingViolations: standingViolations,
      advisoryFindings: advisoryFindings,
      uncheckedNotes: uncheckedNotes,
      blockCount: held.blockCount,
      fixedCount: judged.fixedCount,
      keptCount: kept.keptCount,
      judgedArtifactCount: judged.judgedArtifactCount,
      ...(held.ledger.cwd === undefined ? {} : { cwd: held.ledger.cwd }),
      customDisciplines: judged.customDisciplines,
      isSummaryWanted: request.trigger === TasteCheckTrigger.OnDemand,
    });
    const finalLedger: ITasteCheckLedger = {
      ...held.ledger,
      // Run-screen findings are shown once and never hold, so they leave the open list with this text.
      openFindings: standingViolations,
      updatedAt: nowIso,
      lastCheckedAt: nowIso,
      ...(request.trigger === TasteCheckTrigger.TurnEnd ? { lastTurnEndAt: nowIso } : {}),
    };
    writeTasteCheckLedger(sessionPaths, finalLedger);
    writeMarkers(sessionPaths, finalLedger, checkText, request, deps.nowMs(), judged.deferredCount);
    return {
      isHolding: held.blockCount > 0,
      holdText: checkText,
      standingViolations: standingViolations,
      advisoryFindings: advisoryFindings,
      judgedArtifactCount: judged.judgedArtifactCount,
      fixedCount: judged.fixedCount,
      keptCount: kept.keptCount,
      uncheckedNotes: uncheckedNotes,
      blockCount: held.blockCount,
    };
  } finally {
    releaseTasteCheckLock(sessionPaths);
  }
}
