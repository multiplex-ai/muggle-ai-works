import { existsSync } from "fs";
import { setTimeout as sleep } from "timers/promises";
import { resolveWatchPreferences } from "../../pr-watch/watchPreferences.js";
import { BrainDocumentError } from "../documents/errors.js";
import { createDefaultOpenBrainDeps, openBrain } from "../documents/openBrain.js";
import { BrainResolutionStatus } from "../setting/types.js";
import { BRAIN_POLL_MS, DEFAULT_WAIT_MS, DOCUMENT_POLL_MS } from "./constants.js";
import { readDesignInBrain } from "./designInBrain.js";
import { ApprovalError } from "./errors.js";
import { readApprovalRecord, readDesignStage, resolveSlotBrain } from "./slotFiles.js";
import { ApprovalState, DesignStage, WaitOutcome, type ApprovalDeps, type WaitDeps } from "./types.js";

/** The real machine's edges. */
export function createDefaultApprovalDeps(): ApprovalDeps {
  return { ...createDefaultOpenBrainDeps(), nowMs: Date.now };
}

/** The real machine's edges, waiting as long as a pull request's watch would. */
export function createDefaultWaitDeps(): WaitDeps {
  const lifetimeSeconds = resolveWatchPreferences().watcherLifetimeSeconds;
  return { ...createDefaultApprovalDeps(), sleep: sleep, lifetimeMs: lifetimeSeconds === undefined ? DEFAULT_WAIT_MS : lifetimeSeconds * 1_000 };
}

function readState(slotPath: string, deps: ApprovalDeps): ApprovalState {
  const filed = readApprovalRecord(slotPath)?.filed;
  if (filed) return readDesignInBrain(slotPath, filed, deps).hasValidTick ? ApprovalState.Ticked : ApprovalState.Waiting;
  const isReady = openBrain(resolveSlotBrain(slotPath, deps), deps).status === BrainResolutionStatus.Ready;
  return isReady ? ApprovalState.BrainBack : ApprovalState.BrainAway;
}

/** Where a slot's design stands now; a brain that cannot be read is no answer yet, never an approval. */
export function checkApproval(slotPath: string, deps: ApprovalDeps): ApprovalState {
  if (!existsSync(slotPath)) return ApprovalState.Settled;
  const stage = readDesignStage(slotPath);
  if (stage !== DesignStage.Unrecorded && stage !== DesignStage.PendingInBrain) return ApprovalState.Settled;
  try {
    return readState(slotPath, deps);
  } catch (error) {
    // File system errors are included: a syncing document can be held for a moment.
    const isPassing = error instanceof ApprovalError || error instanceof BrainDocumentError || (error as NodeJS.ErrnoException).code !== undefined;
    if (!isPassing) throw error;
    return readApprovalRecord(slotPath)?.filed ? ApprovalState.Waiting : ApprovalState.BrainAway;
  }
}

/** Waits for a tick, or for the brain when the design is not filed yet. It approves nothing itself. */
export async function waitForApproval(slotPath: string, deps: WaitDeps): Promise<WaitOutcome> {
  const startedAtMs = deps.nowMs();
  for (;;) {
    const state = checkApproval(slotPath, deps);
    if (state === ApprovalState.Ticked) return WaitOutcome.Ticked;
    if (state === ApprovalState.BrainBack) return WaitOutcome.BrainBack;
    if (state === ApprovalState.Settled) return WaitOutcome.Settled;
    const pollMs = state === ApprovalState.Waiting ? DOCUMENT_POLL_MS : BRAIN_POLL_MS;
    if (deps.lifetimeMs > 0) {
      const remainingMs = startedAtMs + deps.lifetimeMs - deps.nowMs();
      if (remainingMs <= 0) return WaitOutcome.Expired;
      await deps.sleep(Math.min(pollMs, remainingMs));
    } else await deps.sleep(pollMs);
  }
}
