import { existsSync, realpathSync } from "fs";
import { basename, dirname, join, relative, resolve, isAbsolute } from "path";
import { PathOutsideRootsError } from "./path-outside-roots-error.js";
import { FileAccessKind, RootAccessMode, type ActivePathGuard, type IsolationRoot, type PathGuardRefusal } from "./types.js";

let activeGuard: ActivePathGuard | undefined;
// Resolved once per guarded run: every guarded call checks every root.
const rootFormsByPath = new Map<string, string[]>();

/**
 * The path with `..` collapsed and every link or junction along it resolved.
 * A path that does not exist yet resolves through its deepest existing
 * ancestor, so a write cannot escape through a linked parent folder.
 */
export function resolveRealPath(requestedPath: string): string {
  let existing = resolve(requestedPath);
  const missingSegments: string[] = [];
  while (!existsSync(existing)) {
    const parent = dirname(existing);
    if (parent === existing) return resolve(requestedPath);
    missingSegments.unshift(basename(existing));
    existing = parent;
  }
  let realExisting: string;
  try {
    realExisting = realpathSync.native(existing);
  } catch {
    realExisting = existing;
  }
  return join(realExisting, ...missingSegments);
}

function comparable(path: string, platform: NodeJS.Platform): string {
  return platform === "win32" || platform === "darwin" ? path.toLowerCase() : path;
}

function isWithin(candidatePath: string, rootPath: string, platform: NodeJS.Platform): boolean {
  const relativePath = relative(comparable(rootPath, platform), comparable(candidatePath, platform));
  return relativePath === "" || (!relativePath.startsWith("..") && !isAbsolute(relativePath));
}

// A root that is itself a link counts both as written and as resolved, so a
// relocated Claude folder still admits its own files.
function rootForms(root: IsolationRoot): string[] {
  const cached = rootFormsByPath.get(root.path);
  if (cached !== undefined) return cached;
  const realRoot = resolveRealPath(root.path);
  const forms = realRoot === root.path ? [root.path] : [root.path, realRoot];
  rootFormsByPath.set(root.path, forms);
  return forms;
}

/** The root that admits `resolvedPath` for `access`, or undefined when none does. */
export function findAllowingRoot(
  resolvedPath: string,
  roots: IsolationRoot[],
  access: FileAccessKind,
  platform: NodeJS.Platform,
): IsolationRoot | undefined {
  const isMutation = access === FileAccessKind.Write || access === FileAccessKind.Delete;
  return roots.find((root) => {
    if (isMutation && root.access === RootAccessMode.ReadOnly) return false;
    return rootForms(root).some((rootPath) =>
      root.isFile ? comparable(rootPath, platform) === comparable(resolvedPath, platform) : isWithin(resolvedPath, rootPath, platform),
    );
  });
}

function refusalReasonOf(resolvedPath: string, roots: IsolationRoot[], platform: NodeJS.Platform): string {
  const readableRoot = findAllowingRoot(resolvedPath, roots, FileAccessKind.Read, platform);
  if (readableRoot) return `${readableRoot.purpose} is read-only`;
  return "outside the service's allowed roots";
}

/**
 * Check one filesystem access against the active guard. Without an active
 * guard — any process but the standing service — it does nothing.
 *
 * @throws PathOutsideRootsError when the resolved path lies outside every root that admits the access; the refusal reaches the guard's sink first.
 */
export function assertPathAllowed(requestedPath: string, access: FileAccessKind): void {
  const guard = activeGuard;
  if (guard === undefined) return;
  const resolvedPath = resolveRealPath(String(requestedPath));
  if (findAllowingRoot(resolvedPath, guard.roots, access, guard.platform)) return;
  const refusal: PathGuardRefusal = {
    at: new Date().toISOString(),
    access: access,
    requestedPath: String(requestedPath),
    resolvedPath: resolvedPath,
    reason: refusalReasonOf(resolvedPath, guard.roots, guard.platform),
  };
  // The sink writes the ledger itself; checking that write against the guard could only recurse.
  activeGuard = undefined;
  try {
    guard.onRefusal(refusal);
  } catch {
    // A refusal the ledger could not record still refuses.
  } finally {
    activeGuard = guard;
  }
  throw new PathOutsideRootsError(refusal);
}

/** Whether a guard is enforcing in this process now. */
export function isPathGuardActive(): boolean {
  return activeGuard !== undefined;
}

/** The roots of the enforcing guard, or undefined when none enforces. */
export function activeGuardRoots(): IsolationRoot[] | undefined {
  return activeGuard?.roots;
}

/**
 * Run `run` with `guard` enforcing every guarded access, then restore whatever
 * enforced before. The standing service's passes are synchronous, so the
 * guard covers exactly the pass.
 */
export function withPathGuard<T>(guard: ActivePathGuard, run: () => T): T {
  const previousGuard = activeGuard;
  activeGuard = guard;
  rootFormsByPath.clear();
  try {
    return run();
  } finally {
    activeGuard = previousGuard;
    rootFormsByPath.clear();
  }
}
