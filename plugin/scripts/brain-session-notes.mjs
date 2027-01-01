import { existsSync, readdirSync, readFileSync, lstatSync, readlinkSync, realpathSync, mkdirSync, statSync, writeFileSync, rmSync, openSync, constants, fstatSync, closeSync, writeSync, unlinkSync, renameSync } from 'fs';
import * as os from 'os';
import { homedir, hostname } from 'os';
import * as path from 'path';
import { join, basename, resolve, dirname, relative, isAbsolute, sep, win32, posix, extname } from 'path';
import { spawnSync, execFileSync } from 'child_process';
import { TextDecoder } from 'util';
import { randomBytes, createHash, createHmac } from 'crypto';

// src/brain/session/sessionNotes.ts

// src/pr-watch/constants.ts
var MUGGLE_DO_SESSIONS_PATH_SEGMENTS = [".muggle-ai", "muggle-do", "sessions"];
var RESULT_FILE_NAME = "result.md";
function readSlotText(filePath) {
  try {
    return readFileSync(filePath, "utf-8");
  } catch {
    return "";
  }
}
function readJsonRecord(filePath) {
  try {
    return asRecord(JSON.parse(readFileSync(filePath, "utf-8")));
  } catch {
    return {};
  }
}
function asRecord(candidate) {
  return candidate !== null && typeof candidate === "object" && !Array.isArray(candidate) ? candidate : {};
}
var TERMINAL_SLOT_PR_STATES = ["merged", "closed"];
var RESULT_FINAL_STATE_LINE = /^\*\*Final state:\*\*[ \t]*([A-Za-z]+)/m;
var STOPPED_SLOT_SUFFIX = ".stopped";
function mcpToolNamePattern(hyphenatedSource) {
  return new RegExp(hyphenatedSource.replaceAll("-", "[-_]"), "i");
}
mcpToolNamePattern("muggle-local-telemetry-skill-emit");
mcpToolNamePattern("muggle-local-(execute-test-generation|execute-replay)");
mcpToolNamePattern(
  "muggle-(local-execute-(test-generation|replay)|remote-workflow-start-test-script-replay)"
);
mcpToolNamePattern("muggle-local-telemetry-event-emit");
mcpToolNamePattern("muggle-remote-user-feedback-create");
var LOCK_POLL_INTERVAL_MS = 10;
var UNRECORDED_LOCK_HOLDER_GRACE_MS = 1e4;
var CHANGE_REPO_REMOTE = "origin";
var SLOT_STATE_FILE_NAME = "state.md";
var SLOT_WORKING_TREE_LINE = /^\s*[-*]?\s*(?:\*\*)?(?:Working tree|Worktree)(?:\*\*)?:\s*(.+)$/gim;
var ABSOLUTE_PATH_IN_TEXT = /([A-Za-z]:[\\/][^\s,()`]*|\/[^\s,()`]+)/;

// src/guardrails/slotFinalized.ts
function isSlotFinalized(slotPath) {
  const finalStateMatch = RESULT_FINAL_STATE_LINE.exec(readSlotText(join(slotPath, RESULT_FILE_NAME)));
  if (!finalStateMatch) return false;
  return TERMINAL_SLOT_PR_STATES.includes(finalStateMatch[1].toLowerCase());
}

// src/guardrails/muggleSlotActivity.ts
function slotWorkingTrees(stateText) {
  return [...stateText.matchAll(SLOT_WORKING_TREE_LINE)].map((lineMatch) => ABSOLUTE_PATH_IN_TEXT.exec(lineMatch[1])?.[1]).filter((path2) => path2 !== void 0);
}
function listLiveSlotPaths(sessionsDir) {
  let slugs;
  try {
    slugs = readdirSync(sessionsDir);
  } catch {
    return [];
  }
  return slugs.filter((slug) => !slug.endsWith(STOPPED_SLOT_SUFFIX)).map((slug) => join(sessionsDir, slug)).filter((slotPath) => !isSlotFinalized(slotPath));
}

// src/hook-budget/constants.ts
var HOOK_CHILD_PROCESS_DEADLINE_MS = 600;

// src/hook-budget/childProcessBudget.ts
var childProcessDeadlineEpochMs = null;
function enforceHookChildProcessDeadline(gatesStartEpochMs = Date.now()) {
  childProcessDeadlineEpochMs = gatesStartEpochMs + HOOK_CHILD_PROCESS_DEADLINE_MS;
}
function boundedChildTimeoutMs(ceilingMs) {
  if (childProcessDeadlineEpochMs === null) return ceilingMs;
  const remainingMs = Math.floor(childProcessDeadlineEpochMs - Date.now());
  return remainingMs > 0 ? Math.min(ceilingMs, remainingMs) : null;
}

// src/guardrails/store/constants.ts
var ATOMIC_REPLACE_RETRY_WINDOW_MS = 250;
var ATOMIC_REPLACE_POLL_INTERVAL_MS = 10;
var HELD_FILE_ERROR_CODES = /* @__PURE__ */ new Set(["EPERM", "EACCES", "EBUSY"]);

// src/guardrails/store/pause.ts
function pauseThread(durationMs) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, durationMs);
}

// src/guardrails/store/types.ts
var HeldFileReplaceError = class extends Error {
  constructor(targetPath, lastRenameError) {
    super(`${targetPath} stayed held by another process; the replacing rename was refused`);
    this.targetPath = targetPath;
    this.lastRenameError = lastRenameError;
    this.name = "HeldFileReplaceError";
  }
};

// src/guardrails/store/atomicReplace.ts
var isHeldFileRefusal = (error) => process.platform === "win32" && HELD_FILE_ERROR_CODES.has(error.code ?? "");
function replaceFileSync(stagingPath, targetPath) {
  const deadline = Date.now() + ATOMIC_REPLACE_RETRY_WINDOW_MS;
  for (; ; ) {
    try {
      renameSync(stagingPath, targetPath);
      return;
    } catch (error) {
      if (!isHeldFileRefusal(error)) throw error;
      if (Date.now() >= deadline) {
        rmSync(stagingPath, { force: true });
        throw new HeldFileReplaceError(targetPath, error);
      }
      pauseThread(ATOMIC_REPLACE_POLL_INTERVAL_MS);
    }
  }
}
var DATA_DIR_NAME = ".muggle-ai";
function getDataDir() {
  return path.join(os.homedir(), DATA_DIR_NAME);
}
function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}
function recordedHolder(lockPath) {
  try {
    return JSON.parse(readFileSync(lockPath, "utf-8"));
  } catch {
    return void 0;
  }
}
function isUnrecordedLockPastGrace(lockPath) {
  try {
    return Date.now() - statSync(lockPath).mtimeMs > UNRECORDED_LOCK_HOLDER_GRACE_MS;
  } catch {
    return false;
  }
}
function breakAbandonedLock(lockPath) {
  const holder = recordedHolder(lockPath);
  const isAbandoned = holder ? holder.host === hostname() && !isProcessAlive(holder.pid) : isUnrecordedLockPastGrace(lockPath);
  if (!isAbandoned) return;
  try {
    unlinkSync(lockPath);
  } catch {
    return;
  }
}
function withFileLock(lockPath, waitMs, run) {
  const deadline = Date.now() + waitMs;
  for (; ; ) {
    let lockFileDescriptor;
    try {
      lockFileDescriptor = openSync(lockPath, "wx");
      writeSync(
        lockFileDescriptor,
        JSON.stringify({
          pid: process.pid,
          host: hostname(),
          acquiredAt: (/* @__PURE__ */ new Date()).toISOString()
        })
      );
    } catch {
      breakAbandonedLock(lockPath);
      if (Date.now() >= deadline) return void 0;
      pauseThread(LOCK_POLL_INTERVAL_MS);
      continue;
    }
    try {
      return run();
    } finally {
      closeSync(lockFileDescriptor);
      try {
        unlinkSync(lockPath);
      } catch {
      }
    }
  }
}

// src/brain/map/types.ts
var BrainSection = /* @__PURE__ */ ((BrainSection2) => {
  BrainSection2["Decisions"] = "decisions";
  BrainSection2["Designs"] = "designs";
  BrainSection2["Facts"] = "facts";
  return BrainSection2;
})(BrainSection || {});

// src/brain/map/constants.ts
var BRAIN_MAP_FILE_NAME = "MUGGLE-BRAIN.md";
var WRITING_RULES_HEADING = "How documents are written";
var SECTION_COLUMN = "Section";
var PATH_COLUMN = "Path";
var HOLDS_COLUMN = "Holds";
var CODE_FENCE = /^\s*(?:```|~~~)/;
var MARKDOWN_HEADING = /^(#{1,6})\s+(\S.*)$/;
var MARKDOWN_BULLET = /^\s*[-*+]\s+(\S.*)$/;
var MARKDOWN_LINK = /^\[[^\]]*\]\(([^)]+)\)$/;
var TABLE_DIVIDER = /^[\s|:-]+$/;
var ROOTED_PATH = /^(?:[\\/~]|[A-Za-z]:)/;
var CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;
var IGNORABLE_CHARACTERS = new RegExp("\\p{Default_Ignorable_Code_Point}", "gu");
var GIT_DIRECTORY_NAME = /^(?:\.git|git~\d+)$/;
var DEPENDENCY_FOLDER_NAMES = /* @__PURE__ */ new Set([
  "node_modules",
  "bower_components",
  "vendor",
  "venv",
  "site-packages",
  "__pycache__"
]);
var MARKDOWN_EXTENSIONS = /* @__PURE__ */ new Set([".md", ".markdown", ".mdx"]);

// src/brain/map/brainPath.ts
function isUnsafePathSegment(segment) {
  const withoutStream = segment.replace(IGNORABLE_CHARACTERS, "").split(":")[0];
  let end = withoutStream.length;
  while (end > 0 && (withoutStream[end - 1] === "." || withoutStream[end - 1] === " ")) end -= 1;
  return end === 0 || GIT_DIRECTORY_NAME.test(withoutStream.slice(0, end).toLowerCase());
}
function normalizeBrainPath(writtenPath) {
  const path2 = writtenPath.trim();
  if (!path2 || CONTROL_CHARACTER.test(path2) || ROOTED_PATH.test(path2)) return void 0;
  const segments = path2.split(/[\\/]+/).filter((segment) => segment !== "" && segment !== ".");
  return segments.some(isUnsafePathSegment) ? void 0 : segments.join("/") || ".";
}

// src/brain/setting/constants.ts
var BRAIN_SETTING_FILE_NAME = "brain.json";
var INSTRUCTION_FILE_NAMES = ["AGENTS.md", "CLAUDE.md"];
var MAX_INSTRUCTION_FILE_BYTES = 1048576;
var INSTRUCTION_LINE = /^\s*(?:[-*+]\s+)?(?:\*\*|__)?Muggle Brain(?:\*\*|__)?:(?:\*\*|__)?\s*(\S.*)$/i;
var WRAPPED_PLACE = /^(?:`([^`]+)`|<([^>]+)>|\[[^\]]*\]\(([^)]+)\))/;
var PLACE_START = /^(?:[\\/]|(?:~|\.{1,2})[\\/]|[A-Za-z]:[\\/])/;
var MAX_PLACE_LENGTH = 4096;
var SCHEMELESS_REMOTE = /^(?:[^@\s/]+@)?([^@:\s/\\]{2,}):(?!\/\/)\/*(.+)$/;
var SCHEMELESS_GIT_LOCATION = /^(?:([A-Za-z0-9_][\w.-]*)@)?([A-Za-z0-9][A-Za-z0-9.-]*):(?![\\/:])(.+)$/;
var GIT_LOCATION_SCHEME = /^(?:https|ssh):\/\//i;
var SAFE_HOST = /^[A-Za-z0-9][A-Za-z0-9.-]*$/;
var SAFE_LOGIN = /^[A-Za-z0-9_][\w.-]*$/;
var SAFE_REPOSITORY_SEGMENT = /^(?!-)(?!\.{1,2}$)[^\s\\:?#%]+$/;
var SCHEME_LIKE_PREFIX = /^[^\\/]{2,}:/;
var DRIVE_PREFIX = /^[A-Za-z]:/;
var DEVICE_PATH = /^[\\/]{2}[?.][\\/]/;
var HOST_ALIASES = {
  "ssh.github.com": "github.com",
  "altssh.gitlab.com": "gitlab.com",
  "altssh.bitbucket.org": "bitbucket.org"
};
var OWNER_FIRST_HOSTS = /* @__PURE__ */ new Set(["github.com", "gitlab.com", "bitbucket.org"]);
var TWO_PART_HOST = "github.com";

// src/e2e-skip/types.ts
var E2eSkipCode = /* @__PURE__ */ ((E2eSkipCode2) => {
  E2eSkipCode2["NoWebSurface"] = "NO_WEB_SURFACE";
  E2eSkipCode2["DevServerUnreachable"] = "DEV_SERVER_UNREACHABLE";
  E2eSkipCode2["EmptyDiff"] = "EMPTY_DIFF";
  E2eSkipCode2["MuggleAuthDown"] = "MUGGLE_AUTH_DOWN";
  E2eSkipCode2["NoPr"] = "NO_PR";
  E2eSkipCode2["UserWaived"] = "USER_WAIVED";
  E2eSkipCode2["NoAppLogicChange"] = "NO_APP_LOGIC_CHANGE";
  E2eSkipCode2["NotApplicable"] = "NOT_APPLICABLE";
  return E2eSkipCode2;
})(E2eSkipCode || {});

// src/e2e-skip/constants.ts
Object.values(E2eSkipCode);
var DEV_SERVER_PROBE_TIMEOUT_MS = 2e3;
var GIT_PROBE_TIMEOUT_MS = 5e3;

// src/e2e-skip/probes.ts
var readTextFile = (path2) => {
  try {
    return readFileSync(path2, "utf8");
  } catch {
    return null;
  }
};
var listFiles = (dir) => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};
var runGit = (args, cwd) => {
  const timeoutMs = boundedChildTimeoutMs(GIT_PROBE_TIMEOUT_MS);
  if (timeoutMs === null) return null;
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      timeout: timeoutMs,
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true
    });
  } catch {
    return null;
  }
};
var hostAndPort = (url) => {
  const withScheme = /^https?:\/\//i.test(url) ? url : `http://${url}`;
  try {
    const parsed = new URL(withScheme);
    const port = parsed.port ? Number(parsed.port) : parsed.protocol === "https:" ? 443 : 80;
    return { host: parsed.hostname, port };
  } catch {
    return null;
  }
};
var isReachable = (url) => {
  const target = hostAndPort(url);
  if (!target) return false;
  const spawnTimeoutMs = boundedChildTimeoutMs(DEV_SERVER_PROBE_TIMEOUT_MS * 2);
  if (spawnTimeoutMs === null) return false;
  const socketTimeoutMs = Math.min(DEV_SERVER_PROBE_TIMEOUT_MS, Math.floor(spawnTimeoutMs / 2));
  const script = `const net=require('net');const s=net.connect(${target.port},${JSON.stringify(target.host)});s.setTimeout(${socketTimeoutMs});s.on('connect',()=>{s.destroy();process.exit(0)});s.on('timeout',()=>{s.destroy();process.exit(1)});s.on('error',()=>process.exit(1));`;
  try {
    execFileSync(process.execPath, ["-e", script], {
      timeout: spawnTimeoutMs,
      stdio: "ignore",
      windowsHide: true
    });
    return true;
  } catch {
    return false;
  }
};
var defaultSkipProbes = {
  readTextFile,
  listFiles,
  runGit,
  isReachable
};

// src/git-dir/constants.ts
var DOT_GIT = ".git";
var GITDIR_POINTER = /^gitdir:\s*(.+?)\s*$/m;
var CONFIG_SECTION_HEADER = /^\s*\[\s*([A-Za-z0-9.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\]/;
var CONFIG_KEY_VALUE = /^\s*([A-Za-z][A-Za-z0-9-]*)\s*=\s*(.*)$/;
var CONFIG_INDIRECTION = /^\s*(?:\[\s*include(?:If)?\b|[^#;]*\binsteadOf\s*=)/im;
function locateGitDir(cwd, readTextFile2) {
  let dir = resolve(cwd);
  for (; ; ) {
    const dotGit = join(dir, DOT_GIT);
    const pointer = readTextFile2(dotGit)?.match(GITDIR_POINTER);
    const gitDir = pointer ? resolve(dir, pointer[1]) : readTextFile2(join(dotGit, "HEAD")) !== null ? dotGit : null;
    if (gitDir) {
      const commonDirPointer = readTextFile2(join(gitDir, "commondir"))?.trim();
      return { gitDir, commonDir: commonDirPointer ? resolve(gitDir, commonDirPointer) : gitDir };
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}
function parseConfigValue(rawValue) {
  const value = rawValue.trim();
  if (value.startsWith('"')) {
    const closingQuote = value.slice(1).search(/(?<!\\)"/);
    const quoted = closingQuote < 0 ? value.slice(1) : value.slice(1, closingQuote + 1);
    return quoted.replace(/\\(["\\])/g, "$1");
  }
  return value.replace(/\s*[#;].*$/, "");
}
function readRemoteUrl(cwd, remote, readTextFile2) {
  const location = locateGitDir(cwd, readTextFile2);
  const config = location ? readTextFile2(join(location.commonDir, "config")) : null;
  if (config === null || CONFIG_INDIRECTION.test(config)) return null;
  let isInRemoteSection = false;
  for (const line of config.split(/\r?\n/)) {
    const header = line.match(CONFIG_SECTION_HEADER);
    if (header) {
      isInRemoteSection = header[1].toLowerCase() === "remote" && header[2] === remote;
      continue;
    }
    const entry = isInRemoteSection ? line.match(CONFIG_KEY_VALUE) : null;
    if (entry && entry[1].toLowerCase() === "url") return parseConfigValue(entry[2]) || null;
  }
  return null;
}

// src/guardrails/changeIdentity.ts
function toRepoKey(host, path2) {
  const repoPath = path2.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "");
  return host && repoPath ? `${host}/${repoPath}`.toLowerCase() : void 0;
}
function repoKeyOfRemoteUrl(remoteUrl) {
  const trimmedUrl = remoteUrl.trim();
  const scpStyle = trimmedUrl.match(/^[^@\s/]+@([^:\s/]+):(?!\/)(.+)$/);
  if (scpStyle) return toRepoKey(scpStyle[1], scpStyle[2]);
  try {
    const parsedUrl = new URL(trimmedUrl);
    return toRepoKey(parsedUrl.hostname, parsedUrl.pathname);
  } catch {
    return void 0;
  }
}

// src/brain/setting/repositoryKey.ts
function repositoryKeyOfRemote(remoteUrl) {
  if (remoteUrl.length > MAX_PLACE_LENGTH) return void 0;
  const key = repoKeyOfRemoteUrl(remoteUrl.trim().replace(SCHEMELESS_REMOTE, "git@$1:$2"));
  if (!key) return void 0;
  const hostEnd = key.indexOf("/");
  const host = key.slice(0, hostEnd);
  return `${HOST_ALIASES[host] ?? host}${key.slice(hostEnd)}`;
}
function ownerOfRepositoryKey(repositoryKey) {
  const segments = repositoryKey.split("/");
  if (segments.length < 3 || segments[0] === "") return void 0;
  return segments.slice(0, OWNER_FIRST_HOSTS.has(segments[0]) ? 2 : -1).join("/");
}
function findWorkingTreeRoot(cwd) {
  let directory = resolve(cwd);
  while (!existsSync(join(directory, DOT_GIT))) {
    const parent = dirname(directory);
    if (parent === directory) return void 0;
    directory = parent;
  }
  return directory;
}
function canonicalPath(path2) {
  try {
    return realpathSync.native(path2);
  } catch {
    return resolve(path2);
  }
}
function readOriginUrl(cwd) {
  const writtenUrl = readRemoteUrl(cwd, CHANGE_REPO_REMOTE, defaultSkipProbes.readTextFile);
  return writtenUrl ?? (defaultSkipProbes.runGit(["remote", "get-url", CHANGE_REPO_REMOTE], cwd)?.trim() || void 0);
}
function findMainWorkingTreeRoot(cwd) {
  const location = locateGitDir(cwd, defaultSkipProbes.readTextFile);
  if (!location) return void 0;
  const commonDir = canonicalPath(location.commonDir);
  return basename(commonDir) === DOT_GIT ? dirname(commonDir) : commonDir;
}
function resolveRepositoryKey(cwd) {
  const mainRoot = findMainWorkingTreeRoot(cwd);
  if (mainRoot === void 0) return void 0;
  const originUrl = readOriginUrl(cwd);
  return (originUrl ? repositoryKeyOfRemote(originUrl) : void 0) ?? mainRoot;
}

// src/brain/setting/types.ts
var BrainEditors = /* @__PURE__ */ ((BrainEditors2) => {
  BrainEditors2["OnlyMe"] = "only-me";
  BrainEditors2["Shared"] = "shared";
  return BrainEditors2;
})(BrainEditors || {});

// src/brain/setting/location.ts
function trimSlashes(path2) {
  let start = 0;
  let end = path2.length;
  while (start < end && path2[start] === "/") start += 1;
  while (end > start && path2[end - 1] === "/") end -= 1;
  return path2.slice(start, end);
}
function toGitLocation(prefix, writtenPath) {
  const path2 = trimSlashes(writtenPath);
  const segments = path2.split("/");
  if (!segments.every((segment) => SAFE_REPOSITORY_SEGMENT.test(segment))) return void 0;
  const location = `${prefix}${path2}`;
  const identity = repositoryKeyOfRemote(location);
  if (!identity || identity.startsWith(`${TWO_PART_HOST}/`) && segments.length !== 2) return void 0;
  return { kind: "git" /* Git */, location, identity };
}
function parseGitLocation(place) {
  if (place.length > MAX_PLACE_LENGTH) return void 0;
  const text = place.trim();
  if (CONTROL_CHARACTER.test(text)) return void 0;
  if (!GIT_LOCATION_SCHEME.test(text)) {
    const schemeless = SCHEMELESS_GIT_LOCATION.exec(text);
    if (!schemeless || !schemeless[1] && !schemeless[2].includes(".")) return void 0;
    return toGitLocation(`${schemeless[1] ? `${schemeless[1]}@` : ""}${schemeless[2]}:`, schemeless[3]);
  }
  let url;
  try {
    url = new URL(text);
  } catch {
    return void 0;
  }
  if (!SAFE_HOST.test(url.hostname)) return void 0;
  if (url.protocol === "https:") return toGitLocation(`https://${url.host}/`, url.pathname);
  if (url.username && !SAFE_LOGIN.test(url.username)) return void 0;
  return toGitLocation(`ssh://${url.username ? `${url.username}@` : ""}${url.host}/`, url.pathname);
}
function parseFolderLocation(text, context) {
  const isWindows = context.platform === "win32";
  const paths = isWindows ? win32 : posix;
  if (SCHEME_LIKE_PREFIX.test(text) || DEVICE_PATH.test(text)) return void 0;
  if (DRIVE_PREFIX.test(text) && !(isWindows && win32.isAbsolute(text))) return void 0;
  if (!isWindows && text.startsWith("\\\\")) return void 0;
  let folder = text;
  if (text.startsWith("~")) {
    if (!/^~(?:[\\/]|$)/.test(text)) return void 0;
    folder = paths.join(context.homeDirectory, text.slice(1));
  }
  const location = paths.resolve(context.baseDirectory, folder);
  return { kind: "folder" /* Folder */, location, identity: isWindows ? location.toLowerCase() : location };
}
function parseBrainLocation(place, context) {
  if (place.length > MAX_PLACE_LENGTH) return void 0;
  const text = place.trim();
  if (!text || text.startsWith("-") || CONTROL_CHARACTER.test(text)) return void 0;
  return parseGitLocation(text) ?? parseFolderLocation(text, context);
}

// src/brain/setting/brainStore.ts
var asRecord2 = (candidate) => candidate !== null && typeof candidate === "object" && !Array.isArray(candidate) ? candidate : {};
function describeNewBrain(place) {
  const lastSegment = place.kind === "git" /* Git */ ? place.location.split(/[/:]/).pop()?.replace(/\.git$/i, "") : basename(place.location);
  return {
    kind: place.kind,
    location: place.location,
    name: lastSegment || place.location,
    mapPath: BRAIN_MAP_FILE_NAME,
    sections: {},
    editors: "shared" /* Shared */
  };
}
function readPlace(fields) {
  if (typeof fields.location !== "string") return void 0;
  if (fields.kind === "git" /* Git */) return parseGitLocation(fields.location);
  return fields.kind === "folder" /* Folder */ && isAbsolute(fields.location) ? { kind: fields.kind, location: fields.location } : void 0;
}
function toBrainChoice(candidate) {
  const fields = asRecord2(candidate);
  if (fields.kind === "none" /* None */) return { kind: "none" /* None */ };
  const place = readPlace(fields);
  if (!place) return void 0;
  const brain = describeNewBrain(place);
  const writtenSections = asRecord2(fields.sections);
  for (const section of Object.values(BrainSection)) {
    const writtenPath = writtenSections[section];
    const sectionPath = typeof writtenPath === "string" ? normalizeBrainPath(writtenPath) : void 0;
    if (sectionPath) brain.sections[section] = sectionPath;
  }
  return {
    ...brain,
    name: typeof fields.name === "string" && fields.name.trim() ? fields.name : brain.name,
    mapPath: (typeof fields.mapPath === "string" ? normalizeBrainPath(fields.mapPath) : void 0) ?? brain.mapPath,
    editors: Object.values(BrainEditors).find((editors) => editors === fields.editors) ?? brain.editors,
    ...fields.isPublicAccepted === true ? { isPublicAccepted: true } : {}
  };
}
function parseStore(text) {
  try {
    return asRecord2(JSON.parse(text.replace(/^\uFEFF/, "")));
  } catch {
    return {};
  }
}
function readStoreForUpdate(filePath) {
  try {
    return parseStore(readFileSync(filePath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}
function readBrainSetting(dataDir = getDataDir()) {
  let store;
  try {
    store = readStoreForUpdate(join(dataDir, BRAIN_SETTING_FILE_NAME));
  } catch {
    store = {};
  }
  const defaultChoice = toBrainChoice(store.default);
  const repositories = Object.entries(asRecord2(store.repositories)).flatMap(([repositoryKey, candidate]) => {
    const choice = toBrainChoice(candidate);
    return choice ? [[repositoryKey, choice]] : [];
  });
  return { ...defaultChoice ? { default: defaultChoice } : {}, repositories: Object.fromEntries(repositories) };
}
function isInsideWorkingTree(workingTreeRoot, folder) {
  const relativePath = relative(workingTreeRoot, folder);
  if (isAbsolute(relativePath)) return false;
  let component = workingTreeRoot;
  for (const segment of relativePath.split(sep).filter(Boolean)) {
    if (isUnsafePathSegment(segment)) return false;
    component = join(component, segment);
    try {
      if (lstatSync(component).isSymbolicLink()) return false;
    } catch (error) {
      if (error.code !== "ENOENT") return false;
    }
  }
  return true;
}

// src/brain/setting/instructionLine.ts
var isPlaceLike = (value) => PLACE_START.test(value) || /[\\/]/.test(value) && !/\s/.test(value);
function findNamedPlace(instructions) {
  let isInCodeBlock = false;
  for (const line of instructions.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (CODE_FENCE.test(line)) {
      isInCodeBlock = !isInCodeBlock;
      continue;
    }
    const writtenValue = isInCodeBlock ? void 0 : INSTRUCTION_LINE.exec(line)?.[1].trimEnd();
    if (!writtenValue || writtenValue.length > MAX_PLACE_LENGTH) continue;
    const wrapped = WRAPPED_PLACE.exec(writtenValue);
    if (wrapped) return wrapped[1] ?? wrapped[2] ?? wrapped[3];
    if (isPlaceLike(writtenValue)) return writtenValue;
  }
  return void 0;
}
function readInstructionFile(workingTreeRoot, fileName) {
  try {
    let filePath = join(workingTreeRoot, fileName);
    if (lstatSync(filePath).isSymbolicLink()) {
      filePath = resolve(dirname(filePath), readlinkSync(filePath));
      if (!isInsideWorkingTree(workingTreeRoot, filePath)) return "";
    }
    const stats = lstatSync(filePath);
    return stats.isFile() && stats.size <= MAX_INSTRUCTION_FILE_BYTES ? readFileSync(filePath, "utf8") : "";
  } catch {
    return "";
  }
}
function readInstructionPlace(workingTreeRoot) {
  for (const fileName of INSTRUCTION_FILE_NAMES) {
    const place = findNamedPlace(readInstructionFile(workingTreeRoot, fileName));
    if (place !== void 0) return place;
  }
  return void 0;
}

// src/brain/setting/resolveBrain.ts
function isReachable2(brain, workingTreeRoot) {
  if (brain.kind === "git" /* Git */) return true;
  try {
    return statSync(brain.location).isDirectory();
  } catch {
    return workingTreeRoot !== void 0 && isInsideWorkingTree(workingTreeRoot, brain.location);
  }
}
var isSamePlace = (choice, place, context) => choice !== void 0 && choice.kind === place.kind && parseBrainLocation(choice.location, context)?.identity === place.identity;
function findSavedDetails(setting, repositoryKey, place, context) {
  const ownChoice = repositoryKey === void 0 ? void 0 : setting.repositories[repositoryKey];
  return [ownChoice, setting.default, ...Object.values(setting.repositories)].find(
    (choice) => isSamePlace(choice, place, context)
  );
}
function belongsToRepository(place, repositoryKey, workingTreeRoot) {
  if (place.kind === "folder" /* Folder */) return workingTreeRoot !== void 0 && isInsideWorkingTree(workingTreeRoot, place.location);
  const owner = ownerOfRepositoryKey(place.identity);
  return owner !== void 0 && repositoryKey !== void 0 && owner === ownerOfRepositoryKey(repositoryKey);
}
function resolveBrain(request) {
  const workingTreeRoot = findWorkingTreeRoot(request.cwd);
  const repositoryKey = resolveRepositoryKey(request.cwd);
  const setting = readBrainSetting(request.dataDir ?? getDataDir());
  const ownChoice = repositoryKey === void 0 ? void 0 : setting.repositories[repositoryKey];
  const context = {
    baseDirectory: workingTreeRoot ?? request.cwd,
    homeDirectory: request.homeDirectory ?? homedir(),
    platform: process.platform
  };
  const toResolution = (rule, brain) => ({
    status: isReachable2(brain, workingTreeRoot) ? "ready" /* Ready */ : "unreachable" /* Unreachable */,
    rule,
    brain
  });
  const fromInstructions = (rule, namedPlace) => {
    const place = parseBrainLocation(namedPlace, context);
    if (!place) return { status: "unconfirmed" /* Unconfirmed */, rule, namedPlace };
    const candidate = findSavedDetails(setting, repositoryKey, place, context) ?? describeNewBrain(place);
    const isTrusted = isSamePlace(ownChoice ?? setting.default, place, context) || belongsToRepository(place, repositoryKey, workingTreeRoot);
    return isTrusted ? toResolution(rule, candidate) : { status: "unconfirmed" /* Unconfirmed */, rule, namedPlace, candidate };
  };
  const fromSetting = (rule, choice) => choice.kind === "none" /* None */ ? { status: "none" /* None */, rule } : toResolution(rule, choice);
  const ownResolution = ownChoice && fromSetting("personal-repository" /* PersonalRepository */, ownChoice);
  const unlessDeclined = (named) => named.status === "unconfirmed" /* Unconfirmed */ ? ownResolution ?? named : named;
  const instructionPlace = workingTreeRoot === void 0 ? void 0 : readInstructionPlace(workingTreeRoot);
  if (instructionPlace !== void 0) return unlessDeclined(fromInstructions("instruction-line" /* InstructionLine */, instructionPlace));
  if (request.namedPlace !== void 0) return unlessDeclined(fromInstructions("named-in-instructions" /* NamedInInstructions */, request.namedPlace));
  if (ownResolution) return ownResolution;
  if (setting.default) return fromSetting("personal-default" /* PersonalDefault */, setting.default);
  return { status: "none" /* None */, rule: "no-setting" /* NoSetting */ };
}

// src/brain/approval/constants.ts
var APPROVAL_RECORD_FILE_NAME = "brain-approval.json";
var BOX_MARKER_LINE = /^\s*<!--\s*muggle-approval\s+([\w-]+)\s*-->\s*$/;
var CHECKBOX_LINE = /^\s*[-*+]\s+\[([ xX])\](?:\s|$)/;
var DESIGN_LINE = /^(\s*(?:[-*]\s+)?(?:\*\*)?Design:(?:\*\*)?\s*)(\S.*)$/;
var BRAIN_LINE = /^\s*(?:[-*]\s+)?(?:\*\*)?Brain:(?:\*\*)?\s*(?:folder|git)\s+(.+?)\s+\((?:ready|unreachable|unconfirmed)\)\s*$/m;
var PENDING_IN_BRAIN_VALUE = "pending \u2014 brain";
var APPROVED_IN_BRAIN_VALUE = "finalized \u2014 approved in the brain";
var REJECTED_VALUE = "rejected";

// src/brain/approval/errors.ts
var ApprovalError = class extends Error {
  constructor(problem, message) {
    super(message);
    this.problem = problem;
    this.name = "ApprovalError";
  }
};

// src/brain/approval/slotFiles.ts
var statePath = (slotPath) => join(slotPath, SLOT_STATE_FILE_NAME);
function toFiledDesign(candidate) {
  const fields = candidate ?? {};
  const { location, path: path2, bodyHash, submissionId, hasUnseenEdits } = fields;
  if (typeof location !== "string" || typeof path2 !== "string" || typeof bodyHash !== "string") return void 0;
  return {
    location,
    path: path2,
    bodyHash,
    ...typeof submissionId === "string" ? { submissionId } : {},
    ...hasUnseenEdits === true ? { hasUnseenEdits: true } : {}
  };
}
function readApprovalRecord(slotPath) {
  const fields = readJsonRecord(join(slotPath, APPROVAL_RECORD_FILE_NAME));
  if (typeof fields.slotId !== "string" || fields.slotId === "") return void 0;
  const filed = toFiledDesign(fields.filed);
  return { slotId: fields.slotId, ...filed ? { filed } : {} };
}
var findDesignLine = (lines) => lines.map((line) => DESIGN_LINE.test(line)).lastIndexOf(true);
function readDesignValue(slotPath) {
  const lines = readSlotText(statePath(slotPath)).split(/\r?\n/);
  return DESIGN_LINE.exec(lines[findDesignLine(lines)] ?? "")?.[2];
}
function readDesignStage(slotPath) {
  const value = readDesignValue(slotPath);
  if (value === void 0) return "unrecorded" /* Unrecorded */;
  if (value.startsWith(PENDING_IN_BRAIN_VALUE)) return "pending-in-brain" /* PendingInBrain */;
  if (value.startsWith(APPROVED_IN_BRAIN_VALUE)) return "approved-in-brain" /* ApprovedInBrain */;
  return value.startsWith(REJECTED_VALUE) ? "rejected" /* Rejected */ : "other" /* Other */;
}
function readSlotPlace(slotPath) {
  const stateText = readSlotText(statePath(slotPath));
  const workingTree = slotWorkingTrees(stateText).find((path2) => existsSync(path2));
  if (workingTree === void 0) {
    throw new ApprovalError("no-working-tree" /* NoWorkingTree */, `${statePath(slotPath)} names no working tree that exists.`);
  }
  const namedPlace = BRAIN_LINE.exec(stateText)?.[1];
  return { workingTree, ...namedPlace === void 0 ? {} : { namedPlace } };
}
function resolveSlotBrain(slotPath, deps) {
  const { workingTree, namedPlace } = readSlotPlace(slotPath);
  return resolveBrain({
    cwd: workingTree,
    dataDir: deps.dataDir,
    ...namedPlace === void 0 ? {} : { namedPlace },
    ...deps.homeDirectory === void 0 ? {} : { homeDirectory: deps.homeDirectory }
  });
}

// src/brain/documents/errors.ts
var BrainDocumentError = class extends Error {
  constructor(problem, message) {
    super(message);
    this.problem = problem;
    this.name = "BrainDocumentError";
  }
};

// src/brain/map/heading.ts
function parseHeading(line) {
  const heading = MARKDOWN_HEADING.exec(line.trimEnd());
  return heading ? { level: heading[1].length, text: heading[2].replace(/\s#+$/, "").trimEnd() } : void 0;
}

// src/brain/map/brainMap.ts
function splitRow(line) {
  const row = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  return row.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\([\\|])/g, "$1"));
}
function readPathCell(cell) {
  const unquoted = cell.replace(/^`(.*)`$/, "$1");
  return MARKDOWN_LINK.exec(unquoted)?.[1] ?? unquoted;
}
var plainText = (cell) => cell.replace(/^(\*\*|__|`)(.*)\1$/, "$2");
function withoutCodeBlocks(text) {
  let isInCodeBlock = false;
  return text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => {
    if (!CODE_FENCE.test(line)) return !isInCodeBlock;
    isInCodeBlock = !isInCodeBlock;
    return false;
  });
}
function readRows(lines) {
  const dividerAt = lines.findIndex((line, index) => {
    if (index === 0 || !line.includes("|") || !line.includes("-") || !TABLE_DIVIDER.test(line)) return false;
    const headers = splitRow(lines[index - 1]).map((header) => header.toLowerCase());
    return headers.includes(SECTION_COLUMN.toLowerCase()) && headers.includes(PATH_COLUMN.toLowerCase());
  });
  if (dividerAt < 0) return [];
  const columns = splitRow(lines[dividerAt - 1]).map((header) => header.toLowerCase());
  const places = [];
  for (const line of lines.slice(dividerAt + 1)) {
    if (!line.includes("|")) break;
    const cells = splitRow(line);
    const cellOf = (column) => cells[columns.indexOf(column.toLowerCase())] ?? "";
    const label = plainText(cellOf(SECTION_COLUMN));
    const path2 = readPathCell(cellOf(PATH_COLUMN));
    if (label && path2) places.push({ label, path: path2, holds: cellOf(HOLDS_COLUMN) });
  }
  return places;
}
var parsePlaces = (lines) => readRows(lines).flatMap((row) => {
  const path2 = normalizeBrainPath(row.path);
  return path2 === void 0 ? [] : [{ ...row, path: path2 }];
});
function parseWritingRules(lines) {
  const rules = [];
  let isInRules = false;
  for (const line of lines) {
    const heading = parseHeading(line);
    if (heading) {
      isInRules = heading.text.toLowerCase() === WRITING_RULES_HEADING.toLowerCase();
      continue;
    }
    if (!isInRules) continue;
    const bullet = MARKDOWN_BULLET.exec(line);
    if (bullet) rules.push(bullet[1].trimEnd());
    else if (rules.length > 0 && /^\s+\S/.test(line)) rules[rules.length - 1] += ` ${line.trim()}`;
  }
  return rules;
}
function parseBrainMap(text) {
  const lines = withoutCodeBlocks(text);
  const title = lines.map(parseHeading).find((heading) => heading?.level === 1);
  return { name: title?.text ?? "", places: parsePlaces(lines), writingRules: parseWritingRules(lines) };
}
function resolveSectionPaths(map, settingPaths) {
  const pathOf = (section) => map?.places.find((place) => place.label.toLowerCase() === section)?.path ?? settingPaths[section] ?? section;
  return {
    ["decisions" /* Decisions */]: pathOf("decisions" /* Decisions */),
    ["designs" /* Designs */]: pathOf("designs" /* Designs */),
    ["facts" /* Facts */]: pathOf("facts" /* Facts */)
  };
}

// src/brain/documents/constants.ts
var GIT_COPIES_FOLDER_NAME = "brain-copies";
var QUOTES_FOLDER_NAME = "brain-quotes";
var DOCUMENT_RECORD_LOCK_WAIT_MS = 2e3;
var GIT_NETWORK_TIMEOUT_MS = 3e4;
var GIT_LOCAL_TIMEOUT_MS = 1e4;
var GIT_COPY_LOCK_WAIT_MS = 35e3;
var GIT_MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
var GIT_BATCH_BYTES = 16 * 1024 * 1024;
var GIT_NETWORK_PROTOCOLS = "https:ssh";
var GIT_COPY_REF = "refs/muggle/brain";
var KEPT_GIT_VARIABLE = /^GIT_(?:SSH|SSH_COMMAND|SSH_VARIANT|SSL_\w+|HTTP_\w+|PROXY_\w+|EXEC_PATH|CONFIG_GLOBAL|CONFIG_SYSTEM|CONFIG_NOSYSTEM)$/i;
var GIT_TREE_FILE = /^100\d{3} blob ([0-9a-f]+) +(\d+)\t([\s\S]+)$/;
var MAX_DOCUMENT_BYTES = 1024 * 1024;
var MAX_DOCUMENTS = 5e3;
var MAX_DOCUMENT_DEPTH = 12;
var QUOTE_WORD_COUNT = 10;
var MAX_QUOTE_HASHES = 3e5;
var QUOTE_WORD = new RegExp("[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}]|(?:(?![\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}])[\\p{L}\\p{M}\\p{N}])+(?:'\\p{L}+)*", "gu");
var MARKDOWN_LINK_TARGET = /\]\([^)\s\]]*(?:\s+"[^"]*")?\)/g;

// src/brain/documents/documentText.ts
function decodeText(bytes) {
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    return text.includes("\0") ? void 0 : text;
  } catch {
    return void 0;
  }
}
var tooLarge = (path2) => new BrainDocumentError("too-large" /* TooLarge */, `${path2} is larger than ${MAX_DOCUMENT_BYTES / 1024} KB.`);
var isMarkdownName = (name) => MARKDOWN_EXTENSIONS.has(extname(name).toLowerCase());
var isSearchedFolder = (name) => !name.startsWith(".") && !DEPENDENCY_FOLDER_NAMES.has(name.toLowerCase());
function isListedPath(path2) {
  const folders = path2.split("/");
  const name = folders.pop() ?? "";
  return normalizeBrainPath(path2) === path2 && !name.startsWith(".") && isMarkdownName(name) && folders.length <= MAX_DOCUMENT_DEPTH && folders.every(isSearchedFolder);
}
function toDocumentPath(writtenPath) {
  const path2 = normalizeBrainPath(writtenPath);
  if (path2 !== void 0 && isMarkdownName(path2)) return path2;
  throw new BrainDocumentError("not-a-document" /* NotADocument */, "Only Markdown files inside the brain can be used. Give the path relative to the brain's root.");
}

// src/brain/documents/folderSource.ts
var isMissing = (error) => error.code === "ENOENT";
var unreachable = () => new BrainDocumentError("unreachable" /* Unreachable */, "The brain's folder cannot be reached. Nothing was written.");
var leadsElsewhere = () => new BrainDocumentError("not-a-document" /* NotADocument */, "The path passes through a link or a file, or leaves the brain, so it was not used.");
function realPathOfMissing(location) {
  try {
    return realpathSync.native(location);
  } catch (error) {
    const parent = dirname(location);
    if (!isMissing(error) || parent === location) throw error;
    return join(realPathOfMissing(parent), basename(location));
  }
}
function openFolderRoot(location) {
  try {
    return statSync(location).isDirectory() ? { location, realPath: realpathSync.native(location), isNew: false } : void 0;
  } catch (error) {
    if (!isMissing(error)) return void 0;
  }
  try {
    return { location, realPath: realPathOfMissing(location), isNew: true };
  } catch {
    return void 0;
  }
}
function isRootPresent(root) {
  let realPath;
  try {
    realPath = realpathSync.native(root.location);
  } catch (error) {
    if (root.isNew && isMissing(error)) return false;
    throw unreachable();
  }
  if (realPath !== root.realPath) throw leadsElsewhere();
  return true;
}
function lstatIfPresent(path2) {
  try {
    return lstatSync(path2);
  } catch (error) {
    if (isMissing(error)) return void 0;
    throw leadsElsewhere();
  }
}
function assertInside(root, realPath) {
  const path2 = relative(root.realPath, realPath).split(sep).join("/");
  if (path2 !== "" && normalizeBrainPath(path2) === void 0) throw leadsElsewhere();
}
function locateDocument(root, path2, shouldCreateFolders = false) {
  const segments = path2.split("/");
  if (sep === "\\" && path2.includes(":")) throw leadsElsewhere();
  if (!isRootPresent(root)) {
    if (!shouldCreateFolders) return void 0;
    mkdirSync(root.location, { recursive: true });
    if (!isRootPresent(root)) throw unreachable();
  }
  let current = root.realPath;
  for (const folder of segments.slice(0, -1)) {
    current = join(current, folder);
    let stats2 = lstatIfPresent(current);
    if (!stats2 && shouldCreateFolders) {
      mkdirSync(current);
      stats2 = lstatIfPresent(current);
    }
    if (!stats2) return void 0;
    if (!stats2.isDirectory()) throw leadsElsewhere();
  }
  assertInside(root, realpathSync.native(current));
  const documentPath = join(current, segments[segments.length - 1]);
  const stats = lstatIfPresent(documentPath);
  if (!stats) return shouldCreateFolders ? documentPath : void 0;
  if (!stats.isFile()) throw leadsElsewhere();
  return documentPath;
}
function readFolderDocument(root, path2) {
  const documentPath = locateDocument(root, path2);
  if (documentPath === void 0) return void 0;
  let fileDescriptor;
  try {
    fileDescriptor = openSync(documentPath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  } catch (error) {
    if (isMissing(error)) return void 0;
    throw new BrainDocumentError("unreachable" /* Unreachable */, `${path2} could not be opened.`);
  }
  try {
    const stats = fstatSync(fileDescriptor);
    if (!stats.isFile()) throw leadsElsewhere();
    if (stats.size > MAX_DOCUMENT_BYTES) throw tooLarge(path2);
    return readFileSync(fileDescriptor);
  } finally {
    closeSync(fileDescriptor);
  }
}
function listFolder(root) {
  const listing = { paths: [], isIncomplete: false };
  if (!isRootPresent(root)) return listing;
  const visit = (folder, depth) => {
    let entries;
    try {
      entries = readdirSync(join(root.realPath, folder), { withFileTypes: true });
    } catch {
      if (folder === "") throw unreachable();
      listing.isIncomplete = true;
      return;
    }
    for (const entry of entries) {
      const path2 = folder ? `${folder}/${entry.name}` : entry.name;
      if (normalizeBrainPath(path2) !== path2) continue;
      if (entry.isFile() && !entry.name.startsWith(".") && isMarkdownName(entry.name)) {
        if (listing.paths.length < MAX_DOCUMENTS) listing.paths.push(path2);
        else listing.isIncomplete = true;
      } else if (entry.isDirectory() && isSearchedFolder(entry.name)) {
        if (depth < MAX_DOCUMENT_DEPTH) visit(path2, depth + 1);
        else listing.isIncomplete = true;
      }
    }
  };
  visit("", 0);
  listing.paths.sort();
  return listing;
}
function createFolderSource(root) {
  return {
    list: () => listFolder(root),
    read: (path2) => readFolderDocument(root, path2),
    *readEach(paths) {
      for (const path2 of paths) {
        let bytes;
        try {
          bytes = readFolderDocument(root, path2);
        } catch {
          continue;
        }
        if (bytes) yield { path: path2, bytes };
      }
    }
  };
}
var SAFE_CONFIGURATION = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "credential.interactive=false"];
function buildEnvironment() {
  const kept = Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name) || KEPT_GIT_VARIABLE.test(name));
  return {
    ...Object.fromEntries(kept),
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "",
    SSH_ASKPASS_REQUIRE: "never",
    GCM_INTERACTIVE: "never",
    GIT_OPTIONAL_LOCKS: "0"
  };
}
function findSshCommand(environment, cwd) {
  if (environment.GIT_SSH_COMMAND) return environment.GIT_SSH_COMMAND;
  const configured = spawnSync("git", ["config", "--get", "core.sshCommand"], {
    cwd,
    encoding: "utf8",
    env: environment,
    stdio: ["ignore", "pipe", "ignore"],
    timeout: GIT_LOCAL_TIMEOUT_MS,
    windowsHide: true
  });
  const sshCommand = configured.status === 0 ? configured.stdout.trim() : "";
  return sshCommand || (environment.GIT_SSH ? void 0 : "ssh");
}
var defaultGitRunner = (args, options) => {
  const environment = { ...buildEnvironment(), GIT_ALLOW_PROTOCOL: options.protocols ?? "" };
  if (options.protocols !== void 0) {
    const sshCommand = findSshCommand(environment, options.cwd);
    if (sshCommand) environment.GIT_SSH_COMMAND = `${sshCommand} -oBatchMode=yes`;
  }
  const spawned = spawnSync("git", [...SAFE_CONFIGURATION, ...args], {
    cwd: options.cwd,
    env: environment,
    input: options.input ?? "",
    maxBuffer: GIT_MAX_OUTPUT_BYTES,
    stdio: ["pipe", "pipe", "ignore"],
    timeout: options.timeoutMs,
    windowsHide: true
  });
  return spawned.error || spawned.status === null ? null : { exitCode: spawned.status, stdout: spawned.stdout };
};
var hashText = (text) => createHash("sha256").update(text).digest("hex").slice(0, 32);

// src/brain/documents/gitSource.ts
var unreadableCopy = () => new BrainDocumentError("unreachable" /* Unreachable */, "Muggle's copy of the brain could not be read. Try again.");
function runGit2(deps, args, isNetwork, input) {
  const timeoutMs = boundedChildTimeoutMs(isNetwork ? GIT_NETWORK_TIMEOUT_MS : GIT_LOCAL_TIMEOUT_MS);
  if (timeoutMs === null) return null;
  return deps.runGit(args, {
    cwd: deps.dataDir,
    timeoutMs,
    ...input === void 0 ? {} : { input },
    ...isNetwork ? { protocols: GIT_NETWORK_PROTOCOLS } : {}
  });
}
function fetchInto(copyPath, location, deps) {
  const created = runGit2(deps, ["init", "--quiet", "--bare", "--template=", "--", copyPath], false);
  if (created?.exitCode !== 0) return created;
  return runGit2(
    deps,
    [
      `--git-dir=${copyPath}`,
      "fetch",
      "--quiet",
      "--force",
      "--no-tags",
      "--no-auto-gc",
      "--no-recurse-submodules",
      "--no-write-fetch-head",
      "--depth=1",
      "--",
      location,
      `+HEAD:${GIT_COPY_REF}`
    ],
    true
  );
}
function fetchLatest(copyPath, location, deps) {
  let fetched = fetchInto(copyPath, location, deps);
  if (!fetched) return void 0;
  if (fetched.exitCode !== 0) {
    const remoteRefs = runGit2(deps, ["ls-remote", "--quiet", "--", location], true);
    if (remoteRefs?.exitCode !== 0) return void 0;
    if (remoteRefs.stdout.length === 0) return null;
    rmSync(copyPath, { recursive: true, force: true });
    fetched = fetchInto(copyPath, location, deps);
    if (fetched?.exitCode !== 0) return void 0;
  }
  const commit = runGit2(deps, [`--git-dir=${copyPath}`, "rev-parse", "--verify", "--quiet", `${GIT_COPY_REF}^{commit}`], false);
  return commit?.exitCode === 0 ? commit.stdout.toString("utf8").trim() : void 0;
}
function listTree(copyPath, commit, deps) {
  const listed = runGit2(deps, [`--git-dir=${copyPath}`, "ls-tree", "-r", "-l", "-z", "--full-tree", commit], false);
  if (listed?.exitCode !== 0) throw unreadableCopy();
  const files = /* @__PURE__ */ new Map();
  for (const entry of listed.stdout.toString("utf8").split("\0")) {
    const file = GIT_TREE_FILE.exec(entry);
    if (file) files.set(file[3], { objectId: file[1], size: Number(file[2]) });
  }
  return files;
}
function readObjects(copyPath, files, deps) {
  const input = files.map((file) => `${file.objectId}
`).join("");
  const printed = runGit2(deps, [`--git-dir=${copyPath}`, "cat-file", "--batch"], false, input);
  if (printed?.exitCode !== 0) throw unreadableCopy();
  let offset = 0;
  return files.map((file) => {
    const header = Buffer.from(`${file.objectId} blob ${file.size}
`);
    const start = offset + header.length;
    if (!printed.stdout.subarray(offset, start).equals(header)) throw unreadableCopy();
    offset = start + file.size + 1;
    return printed.stdout.subarray(start, start + file.size);
  });
}
function createGitSource(copyPath, files, deps) {
  return {
    list: () => {
      const paths = [...files.keys()].filter(isListedPath).sort();
      return { paths: paths.slice(0, MAX_DOCUMENTS), isIncomplete: paths.length > MAX_DOCUMENTS };
    },
    read: (path2) => {
      const file = files.get(path2);
      if (!file) return void 0;
      if (file.size > MAX_DOCUMENT_BYTES) throw tooLarge(path2);
      return readObjects(copyPath, [file], deps)[0];
    },
    *readEach(paths) {
      let batch = [];
      let batchBytes = 0;
      const readBatch = () => {
        const contents = batch.length > 0 ? readObjects(copyPath, batch.map(([, file]) => file), deps) : [];
        const documents = batch.map(([path2], index) => ({ path: path2, bytes: contents[index] }));
        batch = [];
        batchBytes = 0;
        return documents;
      };
      for (const path2 of paths) {
        const file = files.get(path2);
        if (!file || file.size > MAX_DOCUMENT_BYTES) continue;
        if (batchBytes + file.size > GIT_BATCH_BYTES) yield* readBatch();
        batch.push([path2, file]);
        batchBytes += file.size;
      }
      yield* readBatch();
    }
  };
}
function openGitSource(writtenLocation, deps) {
  const location = parseGitLocation(writtenLocation)?.location;
  if (!location) return void 0;
  const copiesFolder = join(deps.dataDir, GIT_COPIES_FOLDER_NAME);
  const copyPath = join(copiesFolder, hashText(location));
  mkdirSync(copiesFolder, { recursive: true, mode: 448 });
  return withFileLock(`${copyPath}.lock`, GIT_COPY_LOCK_WAIT_MS, () => {
    const commit = fetchLatest(copyPath, location, deps);
    if (commit === void 0) return void 0;
    return createGitSource(copyPath, commit === null ? /* @__PURE__ */ new Map() : listTree(copyPath, commit, deps), deps);
  });
}
var splitWords = (text) => text.replace(MARKDOWN_LINK_TARGET, "]").normalize("NFKC").toLowerCase().replace(/’/g, "'").match(QUOTE_WORD) ?? [];
function hashRuns(words, salt) {
  const hashes = [];
  for (let start = 0; start + QUOTE_WORD_COUNT <= words.length; start++) {
    const run = words.slice(start, start + QUOTE_WORD_COUNT).join(" ");
    hashes.push(createHmac("sha256", salt).update(run).digest("base64url").slice(0, 12));
  }
  return hashes;
}
var quotesPath = (location, dataDir) => join(dataDir, QUOTES_FOLDER_NAME, hashText(location));
function readQuotesFile(filePath) {
  let contents;
  try {
    contents = readFileSync(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return void 0;
    throw error;
  }
  const [salt, ...hashes] = contents.split("\n").filter(Boolean);
  if (!salt) throw new Error(`${filePath} is damaged.`);
  return { salt, hashes };
}
function rememberWording(location, text, dataDir = getDataDir()) {
  const words = splitWords(text);
  if (words.length < QUOTE_WORD_COUNT) return;
  const filePath = quotesPath(location, dataDir);
  let isSaved;
  try {
    mkdirSync(join(dataDir, QUOTES_FOLDER_NAME), { recursive: true, mode: 448 });
    isSaved = withFileLock(`${filePath}.lock`, DOCUMENT_RECORD_LOCK_WAIT_MS, () => {
      const stored = readQuotesFile(filePath) ?? { salt: randomBytes(16).toString("hex"), hashes: [] };
      const hashes = new Set(stored.hashes);
      const knownCount = hashes.size;
      for (const hash of hashRuns(words, stored.salt)) hashes.add(hash);
      if (hashes.size === knownCount) return true;
      const stagingPath = `${filePath}.tmp`;
      try {
        writeFileSync(stagingPath, [stored.salt, ...[...hashes].slice(-MAX_QUOTE_HASHES), ""].join("\n"), { mode: 384 });
        replaceFileSync(stagingPath, filePath);
      } finally {
        rmSync(stagingPath, { force: true });
      }
      return true;
    });
  } catch {
    isSaved = void 0;
  }
  if (!isSaved) {
    throw new BrainDocumentError(
      "not-protected" /* NotProtected */,
      `What protects the brain's wording could not be saved in ${join(dataDir, QUOTES_FOLDER_NAME)}, so the document was not used. Try again.`
    );
  }
}

// src/brain/documents/openBrain.ts
function createDefaultOpenBrainDeps() {
  return { dataDir: getDataDir(), runGit: defaultGitRunner };
}
function readMapText(source, mapPath) {
  try {
    const bytes = source.read(mapPath);
    return bytes && decodeText(bytes);
  } catch (error) {
    if (error instanceof BrainDocumentError && error.problem !== "unreachable" /* Unreachable */) return void 0;
    throw error;
  }
}
function describeOpened(connection, source, dataDir, folder) {
  const mapText = readMapText(source, connection.mapPath);
  if (mapText !== void 0) rememberWording(connection.location, mapText, dataDir);
  const map = mapText === void 0 ? void 0 : parseBrainMap(mapText);
  return {
    connection,
    ...map ? { map } : {},
    sections: resolveSectionPaths(map, connection.sections),
    source,
    ...folder ? { folder } : {},
    dataDir
  };
}
function openBrain(resolution, deps = createDefaultOpenBrainDeps()) {
  if (resolution.status !== "ready" /* Ready */) return { status: resolution.status };
  mkdirSync(deps.dataDir, { recursive: true });
  const connection = resolution.brain;
  const folder = connection.kind === "folder" /* Folder */ ? openFolderRoot(connection.location) : void 0;
  try {
    const source = folder ? createFolderSource(folder) : connection.kind === "git" /* Git */ ? openGitSource(connection.location, deps) : void 0;
    if (!source) return { status: "unreachable" /* Unreachable */ };
    return { status: "ready" /* Ready */, brain: describeOpened(connection, source, deps.dataDir, folder) };
  } catch (error) {
    if (error instanceof BrainDocumentError && error.problem === "unreachable" /* Unreachable */) {
      return { status: "unreachable" /* Unreachable */ };
    }
    throw error;
  }
}

// src/brain/documents/readDocuments.ts
function readDocument(brain, writtenPath) {
  const path2 = toDocumentPath(writtenPath);
  const bytes = brain.source.read(path2);
  if (!bytes) return void 0;
  const text = decodeText(bytes);
  if (text === void 0) throw new BrainDocumentError("not-text" /* NotText */, `${path2} is not UTF-8 text.`);
  rememberWording(brain.connection.location, text, brain.dataDir);
  return { path: path2, text };
}

// src/brain/approval/approvalBox.ts
function parseApprovalDocument(text) {
  const lines = text.split(/(?<=\n)/);
  const kept = [];
  const boxes = [];
  for (let index = 0; index < lines.length; index++) {
    const marker = BOX_MARKER_LINE.exec(lines[index]);
    if (!marker) {
      kept.push(lines[index]);
      continue;
    }
    let boxAt = index + 1;
    while (boxAt < lines.length && lines[boxAt].trim() === "") boxAt += 1;
    const checkbox = boxAt < lines.length ? CHECKBOX_LINE.exec(lines[boxAt]) : null;
    if (!checkbox) continue;
    boxes.push({ submissionId: marker[1], isTicked: checkbox[1] !== " " });
    index = boxAt;
  }
  const body = kept.join("");
  return { body: boxes.length > 0 ? `${body.trimEnd()}${body.includes("\r\n") ? "\r\n" : "\n"}` : body, boxes };
}

// src/brain/approval/designInBrain.ts
function openSlotFolder(slotPath, deps) {
  const resolution = resolveSlotBrain(slotPath, deps);
  if (resolution.status === "ready" /* Ready */ && resolution.brain.kind === "git" /* Git */) {
    throw new ApprovalError("not-a-folder" /* NotAFolder */, "This brain is a Git repository, where a design is approved by merging its pull request.");
  }
  const opened = openBrain(resolution, deps);
  if (opened.status === "ready" /* Ready */) return opened.brain;
  throw new ApprovalError("brain-not-ready" /* BrainNotReady */, `The brain cannot be used now: ${opened.status}. The draft stays in the slot.`);
}
function readDesignInBrain(slotPath, filed, deps) {
  const brain = openSlotFolder(slotPath, deps);
  if (brain.connection.location !== filed.location) {
    throw new ApprovalError("brain-changed" /* BrainChanged */, "Another brain is connected than the one the design was filed in. Submit the design again.");
  }
  const stored = readDocument(brain, filed.path);
  if (!stored) throw new ApprovalError("document-missing" /* DocumentMissing */, `${filed.path} is no longer in the brain. Submit the design again.`);
  const document = parseApprovalDocument(stored.text);
  const [box, ...otherBoxes] = document.boxes;
  return {
    brain,
    document,
    hasValidTick: brain.connection.editors === "only-me" /* OnlyMe */ && box !== void 0 && otherBoxes.length === 0 && box.isTicked && box.submissionId === filed.submissionId
  };
}

// src/brain/approval/waitForApproval.ts
function createDefaultApprovalDeps() {
  return { ...createDefaultOpenBrainDeps(), nowMs: Date.now };
}
function readState(slotPath, deps) {
  const filed = readApprovalRecord(slotPath)?.filed;
  if (filed) return readDesignInBrain(slotPath, filed, deps).hasValidTick ? "ticked" /* Ticked */ : "waiting" /* Waiting */;
  const isReady = openBrain(resolveSlotBrain(slotPath, deps), deps).status === "ready" /* Ready */;
  return isReady ? "brain-back" /* BrainBack */ : "brain-away" /* BrainAway */;
}
function checkApproval(slotPath, deps) {
  if (!existsSync(slotPath)) return "settled" /* Settled */;
  const stage = readDesignStage(slotPath);
  if (stage !== "unrecorded" /* Unrecorded */ && stage !== "pending-in-brain" /* PendingInBrain */) return "settled" /* Settled */;
  try {
    return readState(slotPath, deps);
  } catch (error) {
    const isPassing = error instanceof ApprovalError || error instanceof BrainDocumentError || error.code !== void 0;
    if (!isPassing) throw error;
    return readApprovalRecord(slotPath)?.filed ? "waiting" /* Waiting */ : "brain-away" /* BrainAway */;
  }
}

// src/brain/setup/access.ts
function canonicalPath2(path2) {
  const absolutePath = resolve(path2);
  try {
    return realpathSync.native(absolutePath);
  } catch {
    const parent = dirname(absolutePath);
    return parent === absolutePath ? absolutePath : join(canonicalPath2(parent), basename(absolutePath));
  }
}
function holdsPath(folder, path2) {
  const relativePath = relative(canonicalPath2(folder), canonicalPath2(path2));
  return !isAbsolute(relativePath) && relativePath.split(sep)[0] !== "..";
}

// src/brain/session/sessionNotes.ts
function describeBrain(cwd, deps) {
  const resolution = resolveBrain({ cwd, dataDir: deps.dataDir, ...deps.homeDirectory === void 0 ? {} : { homeDirectory: deps.homeDirectory } });
  if (resolution.status !== "ready" /* Ready */ && resolution.status !== "unreachable" /* Unreachable */) return [];
  const name = resolution.brain.name.replace(/\s+/g, " ");
  const reach = resolution.status === "ready" /* Ready */ ? "" : ", out of reach now";
  return [
    `Muggle Brain: the user's knowledge base for this repository is "${name}"${reach}. Look up past decisions and designs with \`muggle brain find "<words>"\`, then \`muggle brain read <doc>\`. It is private: never name, link or quote it in a public place.`
  ];
}
function isWorkOfThisPlace(slotPath, cwd) {
  const { workingTree } = readSlotPlace(slotPath);
  const repositoryKey = resolveRepositoryKey(cwd);
  return holdsPath(cwd, workingTree) || repositoryKey !== void 0 && repositoryKey === resolveRepositoryKey(workingTree);
}
function describeTickedDesign(slotPath, cwd, deps) {
  try {
    const isFiled = readDesignStage(slotPath) === "pending-in-brain" /* PendingInBrain */ && readApprovalRecord(slotPath)?.filed !== void 0;
    if (!isFiled || !isWorkOfThisPlace(slotPath, cwd) || checkApproval(slotPath, deps) !== "ticked" /* Ticked */) return [];
  } catch {
    return [];
  }
  return [
    `Muggle Brain: the user approved the design of "${basename(slotPath)}" in their knowledge base, and its build has not started. Tell them, run \`muggle brain approve --slot "${slotPath}" --by tick\`, then invoke the \`muggle-do\` skill with arguments \`resume slug=${basename(slotPath)}\`. If it was approved before, another session has the build: leave it.`
  ];
}
function renderSessionStartBrainNotes(cwd, deps = createDefaultApprovalDeps(), sessionsPath = join(homedir(), ...MUGGLE_DO_SESSIONS_PATH_SEGMENTS)) {
  if (!existsSync(cwd)) return "";
  enforceHookChildProcessDeadline();
  const notes = [...describeBrain(cwd, deps), ...listLiveSlotPaths(sessionsPath).flatMap((slotPath) => describeTickedDesign(slotPath, cwd, deps))];
  return notes.map((note) => `

${note}`).join("");
}

export { renderSessionStartBrainNotes };
