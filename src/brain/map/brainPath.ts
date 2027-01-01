import { CONTROL_CHARACTER, GIT_DIRECTORY_NAME, IGNORABLE_CHARACTERS, ROOTED_PATH } from "./constants.js";

/** Whether some file system would open this path segment as a parent folder or a git directory. */
export function isUnsafePathSegment(segment: string): boolean {
  // Windows drops a stream suffix and trailing dots and spaces; macOS drops ignorable characters.
  const withoutStream = segment.replace(IGNORABLE_CHARACTERS, "").split(":")[0];
  let end = withoutStream.length;
  while (end > 0 && (withoutStream[end - 1] === "." || withoutStream[end - 1] === " ")) end -= 1;
  return end === 0 || GIT_DIRECTORY_NAME.test(withoutStream.slice(0, end).toLowerCase());
}

/** A path relative to the brain's root, with forward slashes; undefined when it leaves the brain or enters a git directory. */
export function normalizeBrainPath(writtenPath: string): string | undefined {
  const path = writtenPath.trim();
  if (!path || CONTROL_CHARACTER.test(path) || ROOTED_PATH.test(path)) return undefined;
  const segments = path.split(/[\\/]+/).filter((segment) => segment !== "" && segment !== ".");
  return segments.some(isUnsafePathSegment) ? undefined : segments.join("/") || ".";
}
