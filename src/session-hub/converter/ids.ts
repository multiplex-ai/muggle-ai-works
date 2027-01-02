import { randomBytes } from "crypto";

/** A UUIDv7 for the given time: Codex names threads and turns with these. */
export function uuidV7(timeMs: number): string {
  const bytes = randomBytes(16);
  bytes.writeUIntBE(timeMs, 0, 6);
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The folder name Claude Code files a working directory's sessions under: every non-alphanumeric character as `-`. */
export function claudeProjectDirName(cwd: string): string {
  return cwd.replace(/[^A-Za-z0-9]/g, "-");
}

/** Codex's local-time rollout stamp and day folders for a time. */
export function codexRolloutTime(timeMs: number): { dayDirs: string[]; stamp: string } {
  const date = new Date(timeMs);
  const pad = (value: number) => String(value).padStart(2, "0");
  const year = String(date.getFullYear());
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  return {
    dayDirs: [year, month, day],
    stamp: `${year}-${month}-${day}T${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`,
  };
}
