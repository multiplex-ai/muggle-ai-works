import { readdirSync, readFileSync, statSync } from "fs";
import { basename, join } from "path";
import { SLOT_ITERATIONS_DIR_NAME, SLOT_STATE_FILE_NAME, STOPPED_SLOT_SUFFIX } from "../../guardrails/constants.js";
import { parsePrUrl } from "../../pr-walkthrough/gh.js";
import { LAST_SEEN_FILE_NAME, OWNER_FILE_NAME, PRS_FILE_NAME, RESULT_FILE_NAME } from "../../pr-watch/constants.js";
import { optionalString } from "../../watch/field-parsers.js";
import { WorkSessionAgent } from "../../watch/types.js";
import {
  MAX_TRACE_EVENTS,
  SLOT_HEARTBEAT_FILE_NAME,
  SLOT_LINE_PATTERNS,
  SLOT_REQUIREMENTS_FILE_NAME,
  STALE_THRESHOLD_MS,
  TASK_ID_PREFIXES,
} from "../constants.js";
import { clipText, isoOf, latestIso } from "../text.js";
import { DeliverableKind, DeliverableState, SessionActivity, type Deliverable, type SlotReader, type SlotRecord, type TaskEvidence, type TraceEvent } from "../types.js";

function readText(filePath: string): string {
  try {
    return readFileSync(filePath, "utf-8");
  } catch {
    return "";
  }
}

function readJson(filePath: string): unknown {
  try {
    return JSON.parse(readFileSync(filePath, "utf-8")) as unknown;
  } catch {
    return undefined;
  }
}

function mtimeMsOf(filePath: string): number | undefined {
  try {
    return statSync(filePath).mtimeMs;
  } catch {
    return undefined;
  }
}

function recordOf(candidate: unknown): Record<string, unknown> {
  return typeof candidate === "object" && candidate !== null && !Array.isArray(candidate) ? (candidate as Record<string, unknown>) : {};
}

function iterationFilesOf(slotDir: string): string[] {
  try {
    return readdirSync(join(slotDir, SLOT_ITERATIONS_DIR_NAME))
      .filter((fileName) => fileName.endsWith(".md"))
      .sort()
      .map((fileName) => join(slotDir, SLOT_ITERATIONS_DIR_NAME, fileName));
  } catch {
    return [];
  }
}

/**
 * The cache key of a slot: the times of the files it is read from, and the two
 * clock-dependent facts read from them, so a slot is read again when a file
 * changes or when its watcher or its last update ages past the stale threshold.
 */
function signatureOf(slotDir: string, iterationFiles: string[], nowMs: number): string {
  const contentFiles = [SLOT_STATE_FILE_NAME, SLOT_REQUIREMENTS_FILE_NAME, PRS_FILE_NAME, LAST_SEEN_FILE_NAME, OWNER_FILE_NAME, RESULT_FILE_NAME].map((fileName) => join(slotDir, fileName));
  const contentTimes = [...contentFiles, ...iterationFiles].map(mtimeMsOf);
  const heartbeatMs = mtimeMsOf(join(slotDir, SLOT_HEARTBEAT_FILE_NAME));
  const latestContentMs = Math.max(0, ...contentTimes.filter((time): time is number => time !== undefined));
  const isHeartbeatFresh = heartbeatMs !== undefined && nowMs - heartbeatMs <= STALE_THRESHOLD_MS;
  const isRecent = nowMs - latestContentMs <= STALE_THRESHOLD_MS;
  return `${iterationFiles.join(",")}|${contentTimes.join(",")}|${isHeartbeatFresh}|${isRecent}`;
}

/** Each stage marker the cycle wrote, timed by the iteration log that holds it. */
function stageMarkersOf(iterationFiles: string[]): TraceEvent[] {
  const markers: TraceEvent[] = [];
  for (const filePath of iterationFiles) {
    const at = isoOf(mtimeMsOf(filePath)) ?? new Date(0).toISOString();
    for (const line of readText(filePath).match(SLOT_LINE_PATTERNS.stageMarker) ?? []) markers.push({ at: at, text: clipText(line) });
  }
  return markers;
}

/**
 * Where a slot's open PR stands on E2E: failing when the cycle marked it so or
 * left an E2E decision, else what its last Stage 6 or 7 marker says. A skip
 * is neither passing nor failing.
 */
export function e2eStateOf(markers: TraceEvent[], isFailingMarked: boolean): DeliverableState {
  if (isFailingMarked) return DeliverableState.E2eFailing;
  const lastE2eMarker = [...markers].reverse().find((marker) => SLOT_LINE_PATTERNS.e2eStage.test(marker.text));
  if (lastE2eMarker === undefined || SLOT_LINE_PATTERNS.e2eSkipped.test(lastE2eMarker.text)) return DeliverableState.Open;
  if (SLOT_LINE_PATTERNS.e2eFailed.test(lastE2eMarker.text)) return DeliverableState.E2eFailing;
  if (SLOT_LINE_PATTERNS.e2ePassed.test(lastE2eMarker.text)) return DeliverableState.E2ePassing;
  return DeliverableState.Open;
}

function prDeliverablesOf(prsJson: unknown, e2eState: DeliverableState, updatedAt: string): Deliverable[] {
  const entries = Array.isArray(prsJson) ? prsJson : prsJson === undefined ? [] : [prsJson];
  const deliverables: Deliverable[] = [];
  for (const entry of entries.map(recordOf)) {
    const url = optionalString(entry.url);
    if (url === undefined) continue;
    const coordinates = parsePrUrl(url);
    const recordedState = optionalString(entry.state)?.toLowerCase();
    const state = recordedState === "merged" ? DeliverableState.Merged : recordedState === "closed" ? DeliverableState.Closed : e2eState;
    deliverables.push({
      id: `${DeliverableKind.PullRequest}:${url}`,
      kind: DeliverableKind.PullRequest,
      title: coordinates === null ? url : `${coordinates.repo.split("/").pop()}#${coordinates.prNumber}`,
      state: state,
      link: url,
      updatedAt: updatedAt,
    });
  }
  return deliverables;
}

// A design slot's spec follows its design PR; a build slot's follows its `Design:` line.
function specDeliverableOf(stateText: string, designFor: string | undefined, prDeliverables: Deliverable[], updatedAt: string): Deliverable | undefined {
  const designDoc = stateText.match(SLOT_LINE_PATTERNS.designDoc)?.[1];
  if (designFor !== undefined) {
    const designPr = prDeliverables[0];
    const link = designPr?.link;
    return {
      id: `${DeliverableKind.Spec}:${link ?? designFor}`,
      kind: DeliverableKind.Spec,
      title: designDoc === undefined ? "Design" : basename(designDoc),
      state: designPr?.state === DeliverableState.Merged ? DeliverableState.Approved : designPr === undefined ? DeliverableState.Drafting : DeliverableState.InReview,
      ...(link === undefined ? {} : { link: link }),
      updatedAt: updatedAt,
    };
  }
  const designLine = stateText.match(SLOT_LINE_PATTERNS.design);
  if (designLine === null || designLine[1] === "rejected") return undefined;
  const link = designLine[2].match(SLOT_LINE_PATTERNS.url)?.[0];
  if (link === undefined) return undefined;
  return {
    id: `${DeliverableKind.Spec}:${link}`,
    kind: DeliverableKind.Spec,
    title: "Design",
    state: designLine[1] === "finalized" ? DeliverableState.Approved : DeliverableState.InReview,
    link: link,
    updatedAt: updatedAt,
  };
}

function hasOpenDecisionOf(lastSeen: unknown): boolean {
  return Object.values(recordOf(lastSeen)).some((entry) => {
    const prEntry = recordOf(entry);
    if (prEntry.blocked !== undefined && prEntry.blocked !== null) return true;
    return Object.values(recordOf(prEntry.decisions)).some((decision) => recordOf(decision).state === "open");
  });
}

function hasE2eDecisionOf(lastSeen: unknown): boolean {
  return Object.values(recordOf(lastSeen)).some((entry) => recordOf(entry).e2e_decision !== undefined);
}

function isForwardInFlight(lastSeen: unknown): boolean {
  return Object.values(recordOf(lastSeen)).some((entry) => recordOf(entry).forward_stages_in_flight === true);
}

function cycleActivityOf(options: { isAllTerminal: boolean; hasLiveWatcher: boolean; isForwardInFlight: boolean; isRecent: boolean }): SessionActivity {
  if (options.isAllTerminal) return SessionActivity.Done;
  if (options.isForwardInFlight && options.isRecent) return SessionActivity.Working;
  if (options.hasLiveWatcher) return SessionActivity.Waiting;
  return options.isRecent ? SessionActivity.Working : SessionActivity.Gone;
}

/** One slot's task, read from its files; undefined for a folder with no `state.md`. */
export function readSlot(slotsDir: string, slug: string, nowMs: number): SlotRecord | undefined {
  const slotDir = join(slotsDir, slug);
  const stateText = readText(join(slotDir, SLOT_STATE_FILE_NAME));
  if (stateText === "") return undefined;
  const iterationFiles = iterationFilesOf(slotDir);
  const requirementsText = readText(join(slotDir, SLOT_REQUIREMENTS_FILE_NAME));
  const resultText = readText(join(slotDir, RESULT_FILE_NAME));
  const lastSeen = readJson(join(slotDir, LAST_SEEN_FILE_NAME));
  const ownerSessionId = optionalString(recordOf(readJson(join(slotDir, OWNER_FILE_NAME))).session_id);
  const updatedAt = latestIso(
    [SLOT_STATE_FILE_NAME, SLOT_REQUIREMENTS_FILE_NAME, PRS_FILE_NAME, LAST_SEEN_FILE_NAME, RESULT_FILE_NAME, ...iterationFiles].map((file) => isoOf(mtimeMsOf(join(slotDir, file)))),
  );
  const markers = stageMarkersOf(iterationFiles);
  const isFailingMarked = SLOT_LINE_PATTERNS.e2eFailingMark.test(stateText) || SLOT_LINE_PATTERNS.e2eFailingMark.test(resultText) || hasE2eDecisionOf(lastSeen);
  const prsJson = readJson(join(slotDir, PRS_FILE_NAME));
  const prDeliverables = prDeliverablesOf(prsJson, e2eStateOf(markers, isFailingMarked), updatedAt);
  const designFor = stateText.match(SLOT_LINE_PATTERNS.designPrFor)?.[1];
  const spec = specDeliverableOf(stateText, designFor, prDeliverables, updatedAt);
  const isAllTerminal = prDeliverables.length > 0 && prDeliverables.every((deliverable) => deliverable.state === DeliverableState.Merged || deliverable.state === DeliverableState.Closed);
  const heartbeatMs = mtimeMsOf(join(slotDir, SLOT_HEARTBEAT_FILE_NAME));
  const hasLiveWatcher = !isAllTerminal && prDeliverables.length > 0 && heartbeatMs !== undefined && nowMs - heartbeatMs <= STALE_THRESHOLD_MS;
  const goal = stateText.match(SLOT_LINE_PATTERNS.task)?.[1] ?? requirementsText.match(SLOT_LINE_PATTERNS.goal)?.[1] ?? slug;
  const activity = cycleActivityOf({
    isAllTerminal: isAllTerminal,
    hasLiveWatcher: hasLiveWatcher,
    isForwardInFlight: isForwardInFlight(lastSeen),
    isRecent: nowMs - Date.parse(updatedAt) <= STALE_THRESHOLD_MS,
  });
  return {
    slug: slug,
    ...(designFor === undefined ? {} : { designFor: designFor }),
    evidence: {
      id: `${TASK_ID_PREFIXES.slot}${slug}`,
      goal: clipText(goal),
      sessions: [
        {
          sessionId: `${TASK_ID_PREFIXES.slot}${slug}`,
          agent: WorkSessionAgent.Claude,
          name: `muggle-do ${slug}`,
          activity: activity,
          updatedAt: updatedAt,
          link: slotDir,
          events: markers.slice(-MAX_TRACE_EVENTS),
        },
      ],
      deliverables: spec === undefined ? prDeliverables : [spec, ...prDeliverables],
      // A decision left open on a PR that has since merged or closed no longer waits on anyone.
      hasOpenDecision: !isAllTerminal && hasOpenDecisionOf(lastSeen),
      hasLiveWatcher: hasLiveWatcher,
      ...(ownerSessionId === undefined ? {} : { ownerSessionId: ownerSessionId }),
      updatedAt: updatedAt,
    },
  };
}

// A design slot's spec and PR are deliverables of the build it serves, so the two slots are one task.
function foldDesignSlots(records: SlotRecord[]): TaskEvidence[] {
  const recordsBySlug = new Map(records.map((record) => [record.slug, record]));
  const folded: TaskEvidence[] = [];
  for (const record of records) {
    const build = record.designFor === undefined ? undefined : recordsBySlug.get(record.designFor);
    if (build !== undefined && build.designFor === undefined) continue;
    const designs = records.filter((candidate) => candidate.designFor === record.slug && candidate !== record);
    if (designs.length === 0) {
      folded.push(record.evidence);
      continue;
    }
    const designDeliverables = designs.flatMap((design) => design.evidence.deliverables);
    const designLinks = new Set(designDeliverables.map((deliverable) => deliverable.id));
    folded.push({
      ...record.evidence,
      sessions: [...designs.flatMap((design) => design.evidence.sessions), ...record.evidence.sessions],
      deliverables: [...designDeliverables, ...record.evidence.deliverables.filter((deliverable) => !designLinks.has(deliverable.id))],
      hasOpenDecision: record.evidence.hasOpenDecision || designs.some((design) => design.evidence.hasOpenDecision),
      hasLiveWatcher: record.evidence.hasLiveWatcher || designs.some((design) => design.evidence.hasLiveWatcher),
      updatedAt: latestIso([record.evidence.updatedAt, ...designs.map((design) => design.evidence.updatedAt)]),
    });
  }
  return folded;
}

/**
 * A slot reader with its own cache. Every muggle-do slot under `slotsDir` is a
 * task: its goal from `state.md`, its PRs from `prs.json` with their E2E
 * standing, its design spec, its open decisions, and the stage markers the
 * cycle wrote as its trace. A stopped slot is left out.
 */
export function createSlotReader(): SlotReader {
  const cache = new Map<string, { signature: string; record: SlotRecord | undefined }>();
  return (slotsDir, nowMs) => {
    let slugs: string[];
    try {
      slugs = readdirSync(slotsDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !entry.name.endsWith(STOPPED_SLOT_SUFFIX))
        .map((entry) => entry.name);
    } catch {
      return [];
    }
    const records: SlotRecord[] = [];
    for (const slug of slugs) {
      const slotDir = join(slotsDir, slug);
      const signature = signatureOf(slotDir, iterationFilesOf(slotDir), nowMs);
      const cached = cache.get(slotDir);
      const record = cached !== undefined && cached.signature === signature ? cached.record : readSlot(slotsDir, slug, nowMs);
      cache.set(slotDir, { signature: signature, record: record });
      if (record !== undefined) records.push(record);
    }
    return foldDesignSlots(records);
  };
}
