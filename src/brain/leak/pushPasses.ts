import { createHash } from "crypto";
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { BRAIN_SETTING_FILE_NAME } from "../setting/constants.js";
import { writeJsonAtomically } from "../setting/writeJsonAtomically.js";
import { PUSH_PASS_MS, PUSH_PASSES_FILE_NAME } from "./constants.js";
import type { LeakDeps, PushPlan } from "./types.js";

/** Names a push by its commits, where they go and the brains connected; undefined when a target has no known name. */
function identifyPush(plan: PushPlan, dataDir: string): string | undefined {
  const targets = plan.targets.map(({ repositoryKey }) => repositoryKey);
  if (plan.refs.length > 0 || targets.length === 0 || targets.includes(undefined)) return undefined;
  const settingPath = join(dataDir, BRAIN_SETTING_FILE_NAME);
  const setting = existsSync(settingPath) ? readFileSync(settingPath, "utf8") : "";
  return createHash("sha256").update(JSON.stringify([[...plan.commits].sort(), targets.sort(), setting])).digest("hex");
}

/** When each push was checked; passes that ran out, or a damaged file, count as none. */
function readPasses(dataDir: string, nowMs: number): Record<string, number> {
  try {
    const passes = Object.entries(JSON.parse(readFileSync(join(dataDir, PUSH_PASSES_FILE_NAME), "utf8")) as Record<string, unknown>);
    return Object.fromEntries(
      passes.filter((pass): pass is [string, number] => typeof pass[1] === "number" && pass[1] <= nowMs && nowMs - pass[1] < PUSH_PASS_MS),
    );
  } catch {
    return {};
  }
}

/** Remembers that a push was checked and may go, for a hook that has no time to read it. */
export function rememberPushPass(plan: PushPlan, deps: LeakDeps): void {
  const push = identifyPush(plan, deps.dataDir);
  const nowMs = deps.nowMs();
  if (push !== undefined) writeJsonAtomically(join(deps.dataDir, PUSH_PASSES_FILE_NAME), { ...readPasses(deps.dataDir, nowMs), [push]: nowMs });
}

/** Whether this very push was checked within the hour. */
export function hasPushPass(plan: PushPlan, deps: LeakDeps): boolean {
  const push = identifyPush(plan, deps.dataDir);
  return push !== undefined && Object.hasOwn(readPasses(deps.dataDir, deps.nowMs()), push);
}
