import { readFileSync, statSync } from "fs";
import { resolve } from "path";
import { BrainEditors } from "../setting/types.js";
import { refuse } from "./connectBrain.js";
import { MAX_MAP_FILE_BYTES } from "./constants.js";
import { AccessProblem, type ConnectOptions, type ConnectRefusal, type ConnectRequest } from "./types.js";

function readMapFile(filePath: string): string | undefined {
  try {
    const stats = statSync(filePath);
    return stats.isFile() && stats.size <= MAX_MAP_FILE_BYTES ? readFileSync(filePath, "utf8") : undefined;
  } catch {
    return undefined;
  }
}

/** Turns the flags of `muggle brain connect` into a request, refusing ones that contradict each other. */
export function toConnectRequest(options: ConnectOptions, cwd: string): ConnectRequest | ConnectRefusal {
  const isConflicting =
    (options.place !== undefined) === (options.none ?? false) ||
    (options.shared && options.onlyMe) ||
    (options.none && (options.create || options.shared || options.onlyMe || options.allowPublic || options.map !== undefined)) ||
    (options.create && options.map !== undefined);
  if (isConflicting) return refuse(AccessProblem.ConflictingOptions);
  const mapText = options.map === undefined ? undefined : readMapFile(resolve(cwd, options.map));
  if (options.map !== undefined && mapText === undefined) return refuse(AccessProblem.NotAMap);
  return {
    ...(options.place === undefined ? {} : { place: options.place }),
    isNone: options.none ?? false,
    isForThisRepository: options.thisRepo ?? false,
    shouldCreate: options.create ?? false,
    isPublicationAccepted: options.allowPublic ?? false,
    ...(options.shared ? { editors: BrainEditors.Shared } : options.onlyMe ? { editors: BrainEditors.OnlyMe } : {}),
    ...(mapText === undefined ? {} : { approvedMapText: mapText }),
  };
}
