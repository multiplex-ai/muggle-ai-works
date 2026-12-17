/**
 * The daily model-call ceiling chat capture and review comment collection spend from. It has its own file, so
 * turning either one off never resets the day's count. Callers hold the capture lock.
 */

import { readSavedFields, resolveStateFileTimes, writeStateFile } from "./capture-state.js";
import { MAX_MODEL_CALLS_PER_DAY } from "./constants.js";
import type { ModelCallLedger } from "./types.js";

function readTodaysLedger(ledgerPath: string, nowMs: number): ModelCallLedger {
  const today = new Date(nowMs).toISOString().slice(0, "yyyy-mm-dd".length);
  const savedLedger = readSavedFields<ModelCallLedger>(ledgerPath);
  const spentToday = savedLedger.modelCallDay === today ? (savedLedger.modelCallCount ?? 0) : 0;
  return { ...resolveStateFileTimes(savedLedger, ledgerPath), modelCallDay: today, modelCallCount: spentToday };
}

/** Whether today's calls are below `dailyCeiling`. */
export function hasModelCallLeft(ledgerPath: string, nowMs: number, dailyCeiling: number = MAX_MODEL_CALLS_PER_DAY): boolean {
  return readTodaysLedger(ledgerPath, nowMs).modelCallCount < dailyCeiling;
}

/** Count one call against today. Record before calling, so a tick killed mid-call still spends it. */
export function recordModelCall(ledgerPath: string, nowMs: number): void {
  const ledger = readTodaysLedger(ledgerPath, nowMs);
  writeStateFile(ledgerPath, { ...ledger, modelCallCount: ledger.modelCallCount + 1 }, new Date(nowMs).toISOString());
}
