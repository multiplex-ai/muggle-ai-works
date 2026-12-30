import { isAbsolute, resolve } from "path";
import { WINDOWS_ABSOLUTE_PATH } from "./constants.js";

/** A path a shell command names, resolved against the directory the command ran in; an absolute one is kept as written. */
export function resolveShellPath(path: string, workingDirectory: string): string {
  return isAbsolute(path) || WINDOWS_ABSOLUTE_PATH.test(path) ? path : resolve(workingDirectory, path);
}
