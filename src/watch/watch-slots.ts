import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "../service-isolation/guarded-fs.js";
import { basename, dirname, join } from "path";
import { STOPPED_SLOT_SUFFIX, TERMINAL_SLOT_PR_STATES } from "../guardrails/constants.js";
import { isSlotFinalized } from "../guardrails/slotFinalized.js";
import { parsePrUrl } from "../pr-walkthrough/gh.js";
import { LAST_SEEN_FILE_NAME } from "../pr-watch/constants.js";
import { readSlotText } from "../pr-watch/slotFiles.js";
import {
  FOLLOWUP_LOG_FILE,
  PR_POLLING_DISABLED_FILE,
  SERVICE_WATCH_LISTENER,
  SLOT_CLOSED_OUT_BY,
  WATCH_LISTENER_FILE,
  WATCH_REGISTRATION_FILE,
} from "./constants.js";
import { enumValueOf, optionalString } from "./field-parsers.js";
import { readQueuedWakeReport, readServiceLoopReport } from "./service-loop.js";
import { WorkSessionAgent, type SlotPr, type WatchSlotRecord, type WatchSlotRegistration } from "./types.js";

interface PrsJsonEntry {
  url?: unknown;
  state?: unknown;
  provider?: unknown;
  head_sha?: unknown;
}

interface LastSeenEntry {
  cycles_completed?: unknown;
  pushed_shas?: unknown;
  escalated_review_ids?: unknown;
}

function readJsonFile(filePath: string): unknown {
  try {
    return JSON.parse(readFileSync(filePath, "utf-8")) as unknown;
  } catch {
    return undefined;
  }
}

// Only GitHub PRs are tracked; a GitLab MR's slot is read but owes nothing here,
// because every live check goes through `gh`.
function openGithubPrsOf(prsJson: unknown): SlotPr[] {
  const entries = (Array.isArray(prsJson) ? prsJson : prsJson ? [prsJson] : []) as PrsJsonEntry[];
  const openPrs: SlotPr[] = [];
  for (const entry of entries) {
    const recordedState = typeof entry.state === "string" ? entry.state.toLowerCase() : "";
    if ((TERMINAL_SLOT_PR_STATES as readonly string[]).includes(recordedState)) continue;
    if (entry.provider !== undefined && entry.provider !== "github") continue;
    const url = optionalString(entry.url);
    const coordinates = url ? parsePrUrl(url) : null;
    if (!url || !coordinates) continue;
    openPrs.push({
      repo: coordinates.repo,
      number: coordinates.prNumber,
      url: url,
      headSha: optionalString(entry.head_sha),
    });
  }
  return openPrs;
}

function heartbeatMtimeMsOf(slotDir: string): number | undefined {
  try {
    return statSync(join(slotDir, "watch-heartbeat")).mtimeMs;
  } catch {
    return undefined;
  }
}

/**
 * Every slot that still owes a watch: not stopped by its owner, not finalized
 * (a `result.md` recording its PR merged or closed; one seeded at PR open does
 * not count), and holding at least one GitHub PR `prs.json` does not record terminal.
 *
 * Output shape: `[{ slug: "csv-export", slotDir: "…/sessions/csv-export", ownerSessionId: "b34c…", isRegistered: true, openPrs: [{ repo: "o/r", number: 7, url: "…" }] }]`
 */
export function readOpenWatchSlots(slotsDir: string): WatchSlotRecord[] {
  let slugs: string[];
  try {
    slugs = readdirSync(slotsDir);
  } catch {
    return [];
  }
  const slots: WatchSlotRecord[] = [];
  for (const slug of slugs) {
    if (slug.endsWith(STOPPED_SLOT_SUFFIX)) continue;
    const slotDir = join(slotsDir, slug);
    if (isSlotFinalized(slotDir)) continue;
    const openPrs = openGithubPrsOf(readJsonFile(join(slotDir, "prs.json")));
    if (openPrs.length === 0) continue;
    const owner = readJsonFile(join(slotDir, "owner.json")) as { session_id?: unknown; host?: unknown } | undefined;
    slots.push({
      slug: slug,
      slotDir: slotDir,
      ownerSessionId: optionalString(owner?.session_id),
      ownerAgent: enumValueOf(WorkSessionAgent, owner?.host),
      heartbeatMtimeMs: heartbeatMtimeMsOf(slotDir),
      isRegistered: existsSync(join(slotDir, WATCH_REGISTRATION_FILE)),
      openPrs: openPrs,
      lastSeenJson: readSlotText(join(slotDir, LAST_SEEN_FILE_NAME)),
      followupLogLines: readSlotText(join(slotDir, FOLLOWUP_LOG_FILE)).split(/\r?\n/),
      isHeardByService: readSlotText(join(slotDir, WATCH_LISTENER_FILE)).trim() === SERVICE_WATCH_LISTENER,
      serviceLoopReport: readServiceLoopReport(slotDir),
      queuedWakeReport: readQueuedWakeReport(slotDir),
    });
  }
  return slots;
}

/** Whether the owner switched every PR watch off with `polling.disabled`. */
export function isPrPollingDisabled(slotsDir: string): boolean {
  return existsSync(join(dirname(slotsDir), PR_POLLING_DISABLED_FILE));
}

/** Every pull request url a slot its owner stopped on purpose (`<slug>.stopped`) lists. */
export function readStoppedSlotPullRequestUrls(slotsDir: string): Set<string> {
  let slugs: string[];
  try {
    slugs = readdirSync(slotsDir);
  } catch {
    return new Set();
  }
  const urls = new Set<string>();
  for (const slug of slugs.filter((candidate) => candidate.endsWith(STOPPED_SLOT_SUFFIX))) {
    const prsJson = readJsonFile(join(slotsDir, slug, "prs.json"));
    const entries = (Array.isArray(prsJson) ? prsJson : prsJson ? [prsJson] : []) as PrsJsonEntry[];
    for (const entry of entries) {
      const url = optionalString(entry.url);
      if (url) urls.add(url);
    }
  }
  return urls;
}

/**
 * Create a slot for one open pull request that has none, with the `prs.json`
 * the watch and its loop read, so the arm that follows has a PR to watch.
 *
 * @returns The new slot dir, or undefined when a dir by that name exists already.
 */
export function seedPullRequestSlot(slotsDir: string, pr: SlotPr): string | undefined {
  const slotDir = join(slotsDir, `${pr.repo.split("/").pop() ?? pr.repo}-pr${pr.number}`);
  if (existsSync(slotDir)) return undefined;
  mkdirSync(slotDir, { recursive: true });
  writeFileSync(join(slotDir, "prs.json"), `${JSON.stringify([{ repo: pr.repo, number: pr.number, url: pr.url, state: "open" }], null, 2)}\n`);
  return slotDir;
}

/**
 * Opt a slot into out-of-session recovery. Re-registering only refreshes the
 * timestamp, so every arm can call it.
 *
 * @throws When the slot dir has no `prs.json` — there is nothing to watch yet.
 */
export function writeSlotRegistration(slotDir: string, registeredBy: string, now: Date): void {
  if (!existsSync(join(slotDir, "prs.json"))) {
    throw new Error(`${slotDir} has no prs.json — arm the watch before registering it`);
  }
  const registration: WatchSlotRegistration = {
    registered_at: now.toISOString(),
    registered_by: registeredBy,
  };
  writeFileSync(join(slotDir, WATCH_REGISTRATION_FILE), `${JSON.stringify(registration, null, 2)}\n`);
}

function listOrNone(values: unknown): string {
  return Array.isArray(values) && values.length > 0 ? values.join(", ") : "none";
}

function composeClosedOutResult(slotDir: string, pr: SlotPr, terminalState: string, at: string): string {
  const lastSeen = readJsonFile(join(slotDir, LAST_SEEN_FILE_NAME)) as Record<string, LastSeenEntry> | undefined;
  const history = lastSeen?.[`${pr.repo}#${pr.number}`];
  return [
    `# Result — ${basename(slotDir)}`,
    "",
    `**PR:** ${pr.url}`,
    `**Final state:** ${terminalState}`,
    `**Cycles completed:** ${typeof history?.cycles_completed === "number" ? history.cycles_completed : "unknown"}`,
    `**Pushed SHAs:** ${listOrNone(history?.pushed_shas)}`,
    `**Escalated review ids:** ${listOrNone(history?.escalated_review_ids)}`,
    "",
    "## Timeline",
    "",
    `- ${at} PR ${terminalState} — closed out by ${SLOT_CLOSED_OUT_BY} with no watcher or owner session running; post-merge cleanup not run`,
    "",
  ].join("\n");
}

/**
 * Record in a slot that its PR reached an end state on the provider, the way a
 * watcher's terminal tick would: the PR's `prs.json` entry takes the state,
 * `followup.log` gains the terminal line, and `result.md` is written once every
 * PR in the slot is terminal. Only local files change — nothing is sent to the
 * PR, and post-merge cleanup, a session's job, is recorded as not run.
 *
 * @param terminalState - `merged` or `closed`, as `prs.json` spells it.
 * @returns Whether the slot was written.
 */
export function closeOutWatchSlot(slotDir: string, pr: SlotPr, terminalState: string, now: Date): boolean {
  try {
    const prsPath = join(slotDir, "prs.json");
    const prsJson = JSON.parse(readFileSync(prsPath, "utf-8")) as unknown;
    const entries = (Array.isArray(prsJson) ? prsJson : [prsJson]) as PrsJsonEntry[];
    for (const entry of entries) {
      if (entry.url === pr.url) entry.state = terminalState;
    }
    writeFileSync(prsPath, `${JSON.stringify(Array.isArray(prsJson) ? entries : entries[0], null, 2)}\n`);
    const at = now.toISOString().replace(/\.\d+Z$/, "Z");
    appendFileSync(join(slotDir, FOLLOWUP_LOG_FILE),`${at} tick pr=${pr.number} terminal=${terminalState} closed-out-by=${SLOT_CLOSED_OUT_BY}\n`);
    const isSlotTerminal = entries.every(
      (entry) => typeof entry.state === "string" && (TERMINAL_SLOT_PR_STATES as readonly string[]).includes(entry.state.toLowerCase()),
    );
    const resultPath = join(slotDir, "result.md");
    if (isSlotTerminal && !existsSync(resultPath)) writeFileSync(resultPath, composeClosedOutResult(slotDir, pr, terminalState, at));
    return true;
  } catch {
    return false;
  }
}

/** Withdraw a slot from out-of-session recovery; the watch still reports on it. */
export function removeSlotRegistration(slotDir: string): boolean {
  const registrationPath = join(slotDir, WATCH_REGISTRATION_FILE);
  if (!existsSync(registrationPath)) return false;
  rmSync(registrationPath);
  return true;
}
