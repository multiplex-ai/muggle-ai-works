/**
 * The filesystem calls the standing service makes, each checked by the path
 * guard before it reaches `fs`. Outside the service's own pass no guard is
 * active and every call goes straight through, so modules shared with the CLI
 * and the hooks behave as before.
 */
import * as fs from "fs";
import { fileURLToPath } from "url";
import { assertPathAllowed } from "./path-guard.js";
import { FileAccessKind } from "./types.js";

type FsFunction = (...args: unknown[]) => unknown;

function pathOf(target: unknown): string | undefined {
  if (typeof target === "string") return target;
  if (target instanceof URL) return fileURLToPath(target);
  if (Buffer.isBuffer(target)) return target.toString("utf-8");
  return undefined;
}

function assertTargetAllowed(target: unknown, access: FileAccessKind): void {
  const path = pathOf(target);
  if (path !== undefined) assertPathAllowed(path, access);
}

function guarded<T>(original: T, access: FileAccessKind): T {
  const call = original as unknown as FsFunction;
  return ((...args: unknown[]) => {
    assertTargetAllowed(args[0], access);
    return call(...args);
  }) as unknown as T;
}

/** Guarded `fs.readFileSync`. */
export const readFileSync = guarded(fs.readFileSync, FileAccessKind.Read);
/** Guarded `fs.writeFileSync`. */
export const writeFileSync = guarded(fs.writeFileSync, FileAccessKind.Write);
/** Guarded `fs.appendFileSync`. */
export const appendFileSync = guarded(fs.appendFileSync, FileAccessKind.Write);
/** Guarded `fs.mkdirSync`. */
export const mkdirSync = guarded(fs.mkdirSync, FileAccessKind.Write);
/** Guarded `fs.readdirSync`. */
export const readdirSync = guarded(fs.readdirSync, FileAccessKind.List);
/** Guarded `fs.statSync`. */
export const statSync = guarded(fs.statSync, FileAccessKind.Stat);
/** Guarded `fs.existsSync`: a refused path throws rather than reading as absent. */
export const existsSync = guarded(fs.existsSync, FileAccessKind.Stat);
/** Guarded `fs.rmSync`. */
export const rmSync = guarded(fs.rmSync, FileAccessKind.Delete);
/** Guarded `fs.utimesSync`. */
export const utimesSync = guarded(fs.utimesSync, FileAccessKind.Write);

/** Guarded `fs.renameSync`: the source is deleted from and the target written to. */
export const renameSync: typeof fs.renameSync = (oldPath, newPath) => {
  assertTargetAllowed(oldPath, FileAccessKind.Delete);
  assertTargetAllowed(newPath, FileAccessKind.Write);
  fs.renameSync(oldPath, newPath);
};

/** Guarded `fs.copyFileSync`: the source is read and the target written. */
export const copyFileSync: typeof fs.copyFileSync = (source, destination, mode) => {
  assertTargetAllowed(source, FileAccessKind.Read);
  assertTargetAllowed(destination, FileAccessKind.Write);
  fs.copyFileSync(source, destination, mode);
};

// Only a read-only open leaves the file as it was.
function isReadOnlyOpen(flags: unknown): boolean {
  return flags === undefined || flags === "r" || flags === fs.constants.O_RDONLY;
}

/** Guarded `fs.openSync`; reads, writes and closes on the returned descriptor need no further check. */
export const openSync: typeof fs.openSync = (path, flags, mode) => {
  assertTargetAllowed(path, isReadOnlyOpen(flags) ? FileAccessKind.Read : FileAccessKind.Write);
  return fs.openSync(path, flags, mode);
};

export { closeSync, fstatSync, readSync } from "fs";
