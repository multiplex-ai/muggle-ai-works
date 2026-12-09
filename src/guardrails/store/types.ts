/** A replacing rename Windows kept refusing for the whole retry window because another process held the target. */
export class HeldFileReplaceError extends Error {
  constructor(
    readonly targetPath: string,
    readonly lastRenameError: unknown,
  ) {
    super(`${targetPath} stayed held by another process; the replacing rename was refused`);
    this.name = "HeldFileReplaceError";
  }
}

/** The identity recorded inside a lock file, so a stale lock can be told from a live one. */
export interface LockHolder {
  pid: number;
  host: string;
  acquiredAt: string;
}
