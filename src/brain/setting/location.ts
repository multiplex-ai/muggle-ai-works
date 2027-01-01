import { posix, win32 } from "path";
import { CONTROL_CHARACTER } from "../map/constants.js";
import {
  DEVICE_PATH,
  DRIVE_PREFIX,
  GIT_LOCATION_SCHEME,
  MAX_PLACE_LENGTH,
  NETWORK_PATH_START,
  SAFE_HOST,
  SAFE_LOGIN,
  SAFE_REPOSITORY_SEGMENT,
  SCHEMELESS_GIT_LOCATION,
  SCHEME_LIKE_PREFIX,
  TWO_PART_HOST,
} from "./constants.js";
import { repositoryKeyOfRemote } from "./repositoryKey.js";
import { BrainKind, type BrainLocation, type LocationContext } from "./types.js";

/** Whether a written path names another machine or a device. */
export const isNetworkPath = (path: string): boolean => NETWORK_PATH_START.test(path.trim());

function trimSlashes(path: string): string {
  let start = 0;
  let end = path.length;
  while (start < end && path[start] === "/") start += 1;
  while (end > start && path[end - 1] === "/") end -= 1;
  return path.slice(start, end);
}

function toGitLocation(prefix: string, writtenPath: string): BrainLocation | undefined {
  const path = trimSlashes(writtenPath);
  const segments = path.split("/");
  if (!segments.every((segment) => SAFE_REPOSITORY_SEGMENT.test(segment))) return undefined;
  const location = `${prefix}${path}`;
  const identity = repositoryKeyOfRemote(location);
  if (!identity || (identity.startsWith(`${TWO_PART_HOST}/`) && segments.length !== 2)) return undefined;
  return { kind: BrainKind.Git, location: location, identity: identity };
}

/** Reads a git URL, dropping any credentials in it. */
export function parseGitLocation(place: string): BrainLocation | undefined {
  if (place.length > MAX_PLACE_LENGTH) return undefined;
  const text = place.trim();
  if (CONTROL_CHARACTER.test(text)) return undefined;
  if (!GIT_LOCATION_SCHEME.test(text)) {
    const schemeless = SCHEMELESS_GIT_LOCATION.exec(text);
    // Without a login, only a dotted host tells a remote from a folder name.
    if (!schemeless || (!schemeless[1] && !schemeless[2].includes("."))) return undefined;
    return toGitLocation(`${schemeless[1] ? `${schemeless[1]}@` : ""}${schemeless[2]}:`, schemeless[3]);
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return undefined;
  }
  if (!SAFE_HOST.test(url.hostname)) return undefined;
  if (url.protocol === "https:") return toGitLocation(`https://${url.host}/`, url.pathname);
  if (url.username && !SAFE_LOGIN.test(url.username)) return undefined;
  return toGitLocation(`ssh://${url.username ? `${url.username}@` : ""}${url.host}/`, url.pathname);
}

function parseFolderLocation(text: string, context: LocationContext): BrainLocation | undefined {
  const isWindows = context.platform === "win32";
  const paths = isWindows ? win32 : posix;
  if (SCHEME_LIKE_PREFIX.test(text) || DEVICE_PATH.test(text)) return undefined;
  if (DRIVE_PREFIX.test(text) && !(isWindows && win32.isAbsolute(text))) return undefined;
  if (!isWindows && text.startsWith("\\\\")) return undefined;
  let folder = text;
  if (text.startsWith("~")) {
    if (!/^~(?:[\\/]|$)/.test(text)) return undefined;
    folder = paths.join(context.homeDirectory, text.slice(1));
  }
  const location = paths.resolve(context.baseDirectory, folder);
  return { kind: BrainKind.Folder, location: location, identity: isWindows ? location.toLowerCase() : location };
}

/**
 * Reads a git URL or folder as written, without touching the disk or network or expanding anything but a leading `~`.
 * @returns undefined when it is of no supported kind.
 */
export function parseBrainLocation(place: string, context: LocationContext): BrainLocation | undefined {
  if (place.length > MAX_PLACE_LENGTH) return undefined;
  const text = place.trim();
  if (!text || text.startsWith("-") || CONTROL_CHARACTER.test(text)) return undefined;
  return parseGitLocation(text) ?? parseFolderLocation(text, context);
}
