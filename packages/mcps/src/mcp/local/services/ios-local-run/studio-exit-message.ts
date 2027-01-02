import { STUDIO_CLOSING_PROBLEMS, STUDIO_ERROR_LINE, STUDIO_FORCED_EXIT_PREFIX } from "./ios-local-run-constants.js";

/** Why Studio quit, from the last reason it logged; undefined when it logged none. */
export function readStudioExitMessage(stderr: string): string | undefined {
  return [...stderr.matchAll(STUDIO_ERROR_LINE)]
    .map(([, message]) => message)
    .map((message) =>
      message.startsWith(STUDIO_FORCED_EXIT_PREFIX) ? message.slice(STUDIO_FORCED_EXIT_PREFIX.length) : message,
    )
    .filter((message) => !STUDIO_CLOSING_PROBLEMS.some((problem) => message.startsWith(problem)))
    .at(-1);
}
