import { lstatSync } from "fs";
import { isAbsolute, join, relative, sep } from "path";
import { isUnsafePathSegment } from "../map/brainPath.js";

/** Whether a folder, existing or not, is in a working tree by its path, with no link or git directory on the way. */
export function isInsideWorkingTree(workingTreeRoot: string, folder: string): boolean {
  const relativePath = relative(workingTreeRoot, folder);
  if (isAbsolute(relativePath)) return false;
  let component = workingTreeRoot;
  for (const segment of relativePath.split(sep).filter(Boolean)) {
    if (isUnsafePathSegment(segment)) return false;
    component = join(component, segment);
    try {
      // A link checked into the repository could lead anywhere.
      if (lstatSync(component).isSymbolicLink()) return false;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return false;
    }
  }
  return true;
}
