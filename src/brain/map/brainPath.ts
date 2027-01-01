import { CONTROL_CHARACTER, ROOTED_PATH } from "./constants.js";

/** A path relative to the brain's root, with forward slashes; undefined when it leaves the brain or enters a git directory. */
export function normalizeBrainPath(writtenPath: string): string | undefined {
  const path = writtenPath.trim();
  if (!path || CONTROL_CHARACTER.test(path) || ROOTED_PATH.test(path)) return undefined;
  const segments = path.split(/[\\/]+/).filter((segment) => segment !== "" && segment !== ".");
  if (segments.some((segment) => segment === ".." || segment.toLowerCase() === ".git")) return undefined;
  return segments.join("/") || ".";
}
