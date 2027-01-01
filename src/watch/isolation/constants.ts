import { WatchEventKind } from "../types.js";

/** The ledger events the isolation audit lists as refusals. */
export const REFUSAL_EVENT_KINDS: ReadonlySet<WatchEventKind> = new Set([WatchEventKind.GuardRefused, WatchEventKind.ExecutableRefused]);
