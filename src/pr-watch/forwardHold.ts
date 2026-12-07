import type { LastSeenPrEntry } from "./types.js";

/**
 * Whether the pipeline that opened the PR still owns it, so the watch holds every rebase, CI-red and dispatch. The one
 * place "held" is decided: the tick verdict, the arm drain, the watch loop's per-poll read and the follow-through gate
 * all ask here, against the slot's live `last_seen.json`, so lifting the flag reaches each of them on its next read.
 */
export function isForwardStagesInFlight(lastSeenEntry: LastSeenPrEntry): boolean {
  return lastSeenEntry.forward_stages_in_flight === true;
}
