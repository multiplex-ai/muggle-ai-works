import { checkLeak } from "./checkLeak.js";
import { readRecordedPlace, readRequestWording } from "./exemptText.js";
import type { LeakCheck, LeakDeps, PushContents } from "./types.js";

/** {@link checkLeak} with what the slots working in this directory add: the brain they recorded, and the user's request. */
export function checkSlotLeak(cwd: string, contents: PushContents, deps: LeakDeps, sessionsPath?: string): LeakCheck {
  const namedPlace = readRecordedPlace(cwd, sessionsPath);
  return checkLeak(
    {
      cwd: cwd,
      ...(namedPlace === undefined ? {} : { namedPlace: namedPlace }),
      ...contents,
      exemptText: readRequestWording(cwd, sessionsPath),
    },
    deps,
  );
}
