/**
 * Codex's turn-end gate. Codex has no background companion and its hooks cannot wait on a judgment, so its turn end
 * journals the turn's change set and asks the agent to run the check in the foreground, holding the turn while
 * artifacts wait to be judged against stored taste rows or violations stand, within the block budget.
 */

import * as fs from "fs";

import type { HostId } from "../../packages/mcps/src/shared/hosts/types.js";
import { readStoredTaste } from "../../packages/mcps/src/shared/taste-profile/taste-profile-store.js";
import { blockStop } from "../guardrails/emit.js";
import type { HookInput } from "../guardrails/types.js";
import { listUnjudgedChangeSetEvents } from "./artifact-fold.js";
import {
  acquireTasteCheckLock,
  appendTasteCheckEvents,
  isTasteCheckMarkerSet,
  readTasteCheckLedger,
  releaseTasteCheckLock,
  setTasteCheckMarker,
  writeTasteCheckLedger,
} from "./check-ledger-store.js";
import { getTasteCheckSessionPaths } from "./check-paths.js";
import { listJudgeableTasteRows } from "./check-rows.js";
import { applyKeptViolations } from "./check-run.js";
import { TASTE_CHECK_CODEX_RUN_INSTRUCTION, TASTE_CHECK_MAX_BLOCKS } from "./constants.js";
import { TasteCheckTrigger, type ITasteCheckDeps } from "./types.js";

/**
 * The Stop hook output for Codex.
 * @param input - The Stop payload.
 * @param deps - The machine.
 * @param host - The host, for the output's shape.
 * @returns A block naming what the agent must do, or `{}`.
 */
export function answerCodexTurnEnd(input: HookInput, deps: ITasteCheckDeps, host: HostId): string {
  const sessionId = input.session_id ?? "unknown";
  const sessionPaths = getTasteCheckSessionPaths(deps.dataDir, sessionId);
  // A check running in the foreground owns the ledger; this turn end leaves the decision to the next.
  if (!acquireTasteCheckLock(sessionPaths, deps.nowMs())) return "{}";
  try {
    const nowIso = new Date(deps.nowMs()).toISOString();
    const ledger = readTasteCheckLedger(sessionPaths, sessionId, nowIso);
    const cwd = ledger.cwd ?? input.cwd;
    // The check judges an artifact only against stored rows; with none it would pass every artifact unjudged.
    const hasJudgeableRows = listJudgeableTasteRows(readStoredTaste(deps.dataDir), cwd ? deps.resolveProjectId(cwd) : undefined).length > 0;
    if (cwd && hasJudgeableRows) {
      const changeSetEvents = listUnjudgedChangeSetEvents(ledger, cwd, deps.runCommand, deps.dataDir);
      if (changeSetEvents.length > 0) {
        appendTasteCheckEvents(sessionPaths, changeSetEvents);
        setTasteCheckMarker(sessionPaths.pendingPath, true);
      }
    }
    const kept = applyKeptViolations(ledger, { sessionId: sessionId, trigger: TasteCheckTrigger.TurnEnd, host: host, ...(input.last_assistant_message === undefined ? {} : { lastAssistantMessage: input.last_assistant_message }) }, deps);
    const hasStanding = kept.ledger.openFindings.some((finding) => !finding.isAdvisory);
    const isPending = hasJudgeableRows && isTasteCheckMarkerSet(sessionPaths.pendingPath);
    const baseLedger = { ...kept.ledger, ...(cwd === undefined ? {} : { cwd: cwd }), lastTurnEndAt: nowIso, updatedAt: nowIso };
    if ((!isPending && !hasStanding) || kept.ledger.blockCount >= TASTE_CHECK_MAX_BLOCKS) {
      writeTasteCheckLedger(sessionPaths, { ...baseLedger, blockCount: 0 });
      return "{}";
    }
    const blockCount = kept.ledger.blockCount + 1;
    writeTasteCheckLedger(sessionPaths, { ...baseLedger, blockCount: blockCount });
    const holdingText = !isPending && fs.existsSync(sessionPaths.holdingPath) ? fs.readFileSync(sessionPaths.holdingPath, "utf-8") : "";
    const reason = holdingText || `${TASTE_CHECK_CODEX_RUN_INSTRUCTION}\nsessionId: ${sessionId}`;
    return blockStop(`${reason}\n(hold ${blockCount} of ${TASTE_CHECK_MAX_BLOCKS})`, host);
  } finally {
    releaseTasteCheckLock(sessionPaths);
  }
}
