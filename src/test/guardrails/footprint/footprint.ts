import { spawnSync } from "child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, existsSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { performance } from "perf_hooks";
import { HOOK_COMMAND_SCRIPTS } from "../../../guardrails/constants.js";
import {
  CASE_INSENSITIVE_IF_RULE_TOOLS,
  HOOK_IF_RULE,
  NOOP_CALIBRATION_PAYLOAD_READ,
  NOOP_CALIBRATION_PROGRAM,
  NOOP_FIRING_OVERHEAD_BUDGET_MS,
  NOOP_FIRING_WARM_UP_PAIRS,
  NOOP_TRANSCRIPT_PLACEHOLDER,
  PLUGIN_ROOT,
  REGEXP_SYNTAX_CHARACTERS,
  RUNTIME_GIT_REPOSITORY_PLACEHOLDER,
  SHIMMED_PROGRAMS,
  SOURCED_SCRIPT_TRACE,
} from "./constants.js";
import {
  HooksManifestFile,
  HookShellOstype,
  PlatformFamily,
  type FiringBatch,
  type FiringPair,
  type HookCommand,
  type HookEvent,
  type HookGroup,
  type HookSlot,
  type HookSlotCap,
  type HooksManifest,
  type SlotFootprint,
} from "./types.js";

const UNSHIMMED_PATTERN = /(?:^|\s)([\w.+-]+): (?:command not found|No such file or directory)/g;

/**
 * Reads a hook manifest under plugin/hooks.
 * @param manifestFile - Which host's manifest; Claude Code's by default.
 */
export function loadHooksManifest(manifestFile: HooksManifestFile = HooksManifestFile.ClaudeCode): HooksManifest {
  return JSON.parse(readFileSync(join(PLUGIN_ROOT, "hooks", manifestFile), "utf-8")) as HooksManifest;
}

/** Every hook command in the manifest, across all events and matchers. */
export function allHookCommands(manifest: HooksManifest): HookCommand[] {
  return Object.values(manifest.hooks).flatMap((groups) => groups.flatMap((group) => group.hooks));
}

/** Each group's distinct command strings: the `if` variants of one command are one thing the plugin runs. */
export function distinctGroupCommands(manifest: HooksManifest): string[] {
  return Object.values(manifest.hooks).flatMap((groups) =>
    groups.flatMap((group) => [...new Set(group.hooks.map((hook) => hook.command))]),
  );
}

/** Whether a group of `slot`'s event fires for it: the group has no matcher, the slot is not tool-scoped, or its tool name fully matches the matcher regex. */
export function groupFiresForSlot(group: HookGroup, slot: HookSlot): boolean {
  return !group.matcher || !slot.toolName || new RegExp(`^(?:${group.matcher})$`).test(slot.toolName);
}

/**
 * Whether Claude Code launches `hook` for a `toolName` call running `toolCommand`. A rule naming another tool never
 * launches; with no command to judge, every rule for the tool counts, so an inventory of a slot sees each gate it
 * can reach. This does not model Claude Code's Bash parser giving up on a command (an unresolved `$VAR`, a `$(…)`
 * argument, a loop over one), which launches every Bash variant whatever its pattern.
 * @throws When the rule's pattern does not start and end with `*`: matching it against the whole command, as this
 * does, agrees with Claude Code matching each subcommand only for such a pattern.
 */
export function hookRunsForToolCommand(hook: HookCommand, toolName: string | undefined, toolCommand: string | undefined): boolean {
  if (hook.if === undefined) return true;
  const rule = HOOK_IF_RULE.exec(hook.if);
  const [, ruleToolName, rulePattern] = rule ?? [];
  if (!rule || (rulePattern !== undefined && (!rulePattern.startsWith("*") || !rulePattern.endsWith("*")))) {
    throw new Error(`footprint harness cannot model the if rule ${hook.if}`);
  }
  if (toolName !== undefined && ruleToolName !== toolName) return false;
  if (rulePattern === undefined || toolCommand === undefined) return true;
  const literalParts = rulePattern.split("*").map((part) => part.replace(REGEXP_SYNTAX_CHARACTERS, "\\$&"));
  const flags = CASE_INSENSITIVE_IF_RULE_TOOLS.includes(ruleToolName) ? "i" : "";
  return new RegExp(`^${literalParts.join("[\\s\\S]*")}$`, flags).test(toolCommand);
}

/**
 * The commands Claude Code launches when `slot` fires with `payload`, honoring each group's tool-name regex and each
 * hook's `if` rule against the payload's command. Claude Code runs every hook whose rule matches, even two holding
 * the same command. Without a payload, every hook of the matching groups.
 */
export function commandsForSlot(manifest: HooksManifest, slot: HookSlot, payload?: Record<string, unknown>): HookCommand[] {
  const toolInput = payload?.tool_input as { command?: unknown } | undefined;
  const toolCommand = typeof toolInput?.command === "string" ? toolInput.command : undefined;
  const groups = manifest.hooks[slot.event] ?? [];
  return groups
    .filter((group) => groupFiresForSlot(group, slot))
    .flatMap((group) => group.hooks)
    .filter((hook) => hookRunsForToolCommand(hook, slot.toolName, toolCommand));
}

/**
 * Seconds the synchronous hooks `slot` launches for `payload` declare between them, each distinct command once at its longest
 * timeout: Claude Code starts a command's matching `if` variants together, and the dispatcher's claim lets one of
 * them do the work while the rest answer in-shell, so the variants overlap rather than add up.
 */
export function firingTimeoutSeconds(manifest: HooksManifest, slot: HookSlot, payload?: Record<string, unknown>): number {
  const longestTimeoutByCommand = new Map<string, number>();
  for (const hook of commandsForSlot(manifest, slot, payload).filter((command) => !command.async)) {
    longestTimeoutByCommand.set(hook.command, Math.max(longestTimeoutByCommand.get(hook.command) ?? 0, hook.timeout ?? 0));
  }
  return [...longestTimeoutByCommand.values()].reduce((sum, seconds) => sum + seconds, 0);
}

function runBash(script: string, env: NodeJS.ProcessEnv = process.env, input = ""): { stdout: string; stderr: string } {
  const bashRun = spawnSync("bash", ["-c", script], { input: input, encoding: "utf-8", env: env });
  // A missing bash returns at once with nothing run, which would time and count every hook as free.
  if (bashRun.error) throw new Error(`bash could not run the hook (${bashRun.error.message}); put Git Bash on PATH`);
  return { stdout: bashRun.stdout ?? "", stderr: bashRun.stderr ?? "" };
}

/** `nativePath` in the form bash accepts: Git Bash needs POSIX paths inside PATH (a drive colon would split the entry) and in redirects. */
export function toBashPathArg(nativePath: string): string {
  if (process.platform !== "win32") return nativePath;
  const cygpathRun = spawnSync("bash", ["-c", 'cygpath -u "$1"', "_", nativePath], { encoding: "utf-8" });
  return (cygpathRun.stdout ?? "").trim() || nativePath.replace(/\\/g, "/");
}

/**
 * Builds a directory of logging shims, one per SHIMMED_PROGRAMS entry found on this machine. Each
 * shim appends its name to $FOOTPRINT_SPAWN_LOG and execs the real binary by absolute path, so a
 * hook run with PATH set to this directory records every external program it starts. `gh` is
 * stubbed to fail instead, so no measurement can reach the network.
 */
export function createSpawnShimDirectory(): string {
  const shimDirectory = mkdtempSync(join(tmpdir(), "footprint-shims-"));
  const lookup = runBash(
    `for program in ${SHIMMED_PROGRAMS.join(" ")}; do printf '%s=%s\\n' "$program" "$(type -P "$program")"; done`,
  ).stdout;
  const realPaths = new Map<string, string>();
  for (const line of lookup.split("\n")) {
    const [program, realPath] = line.trim().split("=");
    if (program && realPath) realPaths.set(program, realPath);
  }
  const realBash = realPaths.get("bash");
  if (!realBash) throw new Error("footprint harness: bash not found on PATH");
  for (const [program, realPath] of realPaths) {
    const body =
      program === "gh"
        ? `printf '%s\\n' gh >> "$FOOTPRINT_SPAWN_LOG"\nexit 1\n`
        : `printf '%s\\n' ${program} >> "$FOOTPRINT_SPAWN_LOG"\nexec "${realPath}" "$@"\n`;
    const shimPath = join(shimDirectory, program);
    writeFileSync(shimPath, `#!${realBash}\n${body}`);
    chmodSync(shimPath, 0o755);
  }
  return shimDirectory;
}

function createInstalledUserHome(): string {
  const home = mkdtempSync(join(tmpdir(), "footprint-home-"));
  mkdirSync(join(home, ".muggle-ai"), { recursive: true });
  return home;
}

function createCommittedGitRepository(home: string): string {
  const repository = join(home, "repo");
  mkdirSync(repository, { recursive: true });
  writeFileSync(join(repository, "README.md"), "# Repo\n");
  // HOME is the scenario's own, so no git config of the user's, signing included, reaches the fixture commit.
  const gitEnv: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@example.com",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@example.com",
  };
  for (const gitArgs of [["init", "-q"], ["add", "README.md"], ["commit", "-q", "-m", "init"]]) {
    spawnSync("git", gitArgs, { cwd: repository, env: gitEnv, encoding: "utf-8", windowsHide: true });
  }
  return repository;
}

/**
 * `payload` as the JSON a host would send: a transcript placeholder swapped for a real file under `home` whose last
 * turn claims nothing, so the capability-claim gate reads it and stays quiet, and a working-directory placeholder
 * swapped for a committed git repository under `home`.
 */
export function hookPayloadJson(payload: Record<string, unknown>, home: string): string {
  const hostPayload: Record<string, unknown> = { ...payload };
  if (payload.transcript_path === NOOP_TRANSCRIPT_PLACEHOLDER) {
    const transcriptPath = join(home, "transcript.jsonl");
    writeFileSync(transcriptPath, `${JSON.stringify({ type: "assistant", message: "All tests pass." })}\n`);
    hostPayload.transcript_path = transcriptPath;
  }
  if (payload.cwd === RUNTIME_GIT_REPOSITORY_PLACEHOLDER) hostPayload.cwd = createCommittedGitRepository(home);
  return JSON.stringify(hostPayload);
}

function noopFiringInput(cap: HookSlotCap): { payload: string; env: NodeJS.ProcessEnv } {
  const home = createInstalledUserHome();
  return {
    payload: hookPayloadJson(cap.noopPayload, home),
    env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_PLUGIN_ROOT: toBashPathArg(PLUGIN_ROOT) },
  };
}

function timeBashScripts(scripts: string[], input: { payload: string; env: NodeJS.ProcessEnv }): number {
  const startedAt = performance.now();
  for (const script of scripts) runBash(script, input.env, input.payload);
  return performance.now() - startedAt;
}

/**
 * Wall time, in milliseconds, for one no-op firing of every command in a slot with the real PATH:
 * what the harness makes a user wait on each tool call, prompt or turn end.
 */
export function timeSlotNoopFiring(manifest: HooksManifest, cap: HookSlotCap): number {
  const commands = commandsForSlot(manifest, cap.slot, cap.noopPayload).map((command) => command.command);
  return timeBashScripts(commands, noopFiringInput(cap));
}

/**
 * One `bash -c` body per command a slot launches, holding no hook logic: each starts a second bash off Git Bash as
 * hook-entry.sh does, reads the payload as guardrail-lib.sh does, and forks its share of the slot's no-op spawns, the
 * first launches taking the remainder.
 *
 * Output shape: `["case ${OSTYPE:-} in msys* | cygwin*) IFS= read -r -d \"\" payload || true; x=$(exec true) ;; *) exec bash -c '…' ;; esac"]`
 */
export function calibrationScriptsFor(commandCount: number, spawnCount: number): string[] {
  return Array.from({ length: commandCount }, (_, launchIndex) => {
    const spawnShare = Math.floor(spawnCount / commandCount) + (launchIndex < spawnCount % commandCount ? 1 : 0);
    // Reading stdin is what a hook does first; a launch that skipped it could exit before the harness finished
    // writing the payload, and the write would fail with EPIPE.
    const body = [NOOP_CALIBRATION_PAYLOAD_READ, ...Array.from({ length: spawnShare }, () => `x=$(exec ${NOOP_CALIBRATION_PROGRAM})`)].join("; ");
    return `case \${OSTYPE:-} in msys* | cygwin*) ${body} ;; *) exec bash -c '${body}' ;; esac`;
  });
}

/** Wall time, in milliseconds, for a slot's calibration firing: its launches and spawn ceiling, fed its no-op payload. */
export function timeCalibrationFiring(manifest: HooksManifest, cap: HookSlotCap): number {
  const commandCount = commandsForSlot(manifest, cap.slot, cap.noopPayload).length;
  return timeBashScripts(calibrationScriptsFor(commandCount, cap.maxNoopSpawns), noopFiringInput(cap));
}

/** One no-op firing of a slot, then its calibration firing. */
export function timeNoopFiringPair(manifest: HooksManifest, cap: HookSlotCap): FiringPair {
  return { hookMs: timeSlotNoopFiring(manifest, cap), calibrationMs: timeCalibrationFiring(manifest, cap) };
}

/** `manifest` with every command of `event` made to sleep `delaySeconds` first: a no-op path that grew. */
export function manifestWithCommandDelay(manifest: HooksManifest, event: HookEvent, delaySeconds: number): HooksManifest {
  const delayedGroups = (manifest.hooks[event] ?? []).map((group) => ({
    ...group,
    hooks: group.hooks.map((hook) => ({ ...hook, command: `sleep ${delaySeconds}; ${hook.command}` })),
  }));
  return { hooks: { ...manifest.hooks, [event]: delayedGroups } };
}

/** The OS family whose overhead budget applies on `nodePlatform`. */
export function platformFamilyOf(nodePlatform: NodeJS.Platform): PlatformFamily {
  return nodePlatform === "win32" ? PlatformFamily.Windows : PlatformFamily.Posix;
}

/** The no-op firing overhead budget for `platformFamily`. */
export function noopFiringOverheadBudgetMs(platformFamily: PlatformFamily): number {
  return NOOP_FIRING_OVERHEAD_BUDGET_MS[platformFamily];
}

/** The middle of `values` once sorted; the upper of the two middles for an even count. */
export function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Times `timeFiringPair` in batches of `runsPerBatch` after discarding the warm-up pairs, stopping at the first batch
 * whose median overhead (hook minus calibration) is within `budgetMs` or after `maxBatches`; the last batch is the verdict.
 *
 * Output shape: `[{ pairs: [{ hookMs: 24, calibrationMs: 11 }, ...], hookMedianMs: 24, calibrationMedianMs: 11, overheadMedianMs: 13 }]`
 */
export function timeFiringBatches(
  timeFiringPair: () => FiringPair,
  runsPerBatch: number,
  maxBatches: number,
  budgetMs: number,
): FiringBatch[] {
  for (let warmUpIndex = 0; warmUpIndex < NOOP_FIRING_WARM_UP_PAIRS; warmUpIndex++) timeFiringPair();
  const batches: FiringBatch[] = [];
  do {
    const pairs = Array.from({ length: runsPerBatch }, () => timeFiringPair());
    batches.push({
      pairs: pairs,
      hookMedianMs: medianOf(pairs.map((pair) => pair.hookMs)),
      calibrationMedianMs: medianOf(pairs.map((pair) => pair.calibrationMs)),
      overheadMedianMs: medianOf(pairs.map((pair) => pair.hookMs - pair.calibrationMs)),
    });
  } while (batches.length < maxBatches && batches[batches.length - 1].overheadMedianMs > budgetMs);
  return batches;
}

/**
 * One line per batch with its medians and every pair, rounded to whole milliseconds.
 *
 * Output shape: `batch 1: hook 24ms, calibration 11ms, overhead 13ms (hook/calibration pairs: 22/10, 23/11)`
 */
export function describeFiringBatches(batches: FiringBatch[]): string {
  return batches
    .map((batch, batchIndex) => {
      const pairs = batch.pairs.map((pair) => `${Math.round(pair.hookMs)}/${Math.round(pair.calibrationMs)}`).join(", ");
      return (
        `batch ${batchIndex + 1}: hook ${Math.round(batch.hookMedianMs)}ms, calibration ${Math.round(batch.calibrationMedianMs)}ms, ` +
        `overhead ${Math.round(batch.overheadMedianMs)}ms (hook/calibration pairs: ${pairs})`
      );
    })
    .join("\n");
}

/**
 * Fires every command of a slot once with the slot's no-op payload, the way Claude Code would, and
 * records what each command exec'd beyond its own launch. HOME is a throwaway dir that already
 * holds `.muggle-ai`, matching an installed user, so the Windows home-resolution fallback stays
 * off and the counts agree across platforms. `shellOstype` stands the harness's bash in for the
 * shell Claude Code runs hooks in on that platform; without it, the bash's own OSTYPE decides.
 *
 * Output shape: `{ commandCount: 9, ownLaunchCount: 9, spawnedPrograms: ["cat", "grep"], unshimmedPrograms: [] }`
 */
export function measureSlotFootprint(
  manifest: HooksManifest,
  cap: HookSlotCap,
  shimDirectory: string,
  shellOstype?: HookShellOstype,
): SlotFootprint {
  const commands = commandsForSlot(manifest, cap.slot, cap.noopPayload);
  const home = createInstalledUserHome();
  const payload = hookPayloadJson(cap.noopPayload, home);
  const shimPathForBash = toBashPathArg(shimDirectory);
  const ostypePrelude = shellOstype ? `OSTYPE='${shellOstype}'; ` : "";
  let ownLaunchCount = 0;
  const spawnedPrograms: string[] = [];
  const unshimmedPrograms: string[] = [];
  commands.forEach((command, index) => {
    const spawnLog = join(home, `spawns-${index}.log`);
    const { stderr } = runBash(
      `${ostypePrelude}PATH='${shimPathForBash}'; ${command.command}`,
      {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        CLAUDE_PLUGIN_ROOT: toBashPathArg(PLUGIN_ROOT),
        FOOTPRINT_SPAWN_LOG: toBashPathArg(spawnLog),
        MUGGLE_GUARDRAIL_GH_CALLS: "off",
      },
      payload,
    );
    const logged = existsSync(spawnLog) ? readFileSync(spawnLog, "utf-8").split("\n").filter(Boolean) : [];
    // Off Git Bash the first entry is the bash hook-entry.sh hands the script to: the command's own launch, counted
    // as maxCommands rather than as a no-op spawn. Inside Git Bash the script runs in place and there is none.
    const isOwnLaunch = logged[0] === "bash";
    if (isOwnLaunch) ownLaunchCount++;
    spawnedPrograms.push(...logged.slice(isOwnLaunch ? 1 : 0));
    for (const match of stderr.matchAll(UNSHIMMED_PATTERN)) unshimmedPrograms.push(match[1]);
  });
  return {
    commandCount: commands.length,
    ownLaunchCount: ownLaunchCount,
    spawnedPrograms: spawnedPrograms,
    unshimmedPrograms: unshimmedPrograms,
  };
}

/**
 * Fires every command of a slot once with the slot's no-op payload, sourced into Git Bash's shell so one xtrace
 * follows the whole run, and lists the gate scripts each command read: the names in its `set --` list it sourced.
 *
 * Output shape: `["guardrail-reaped-work-gate.sh", "guardrail-question-gate.sh", "guardrail-reaped-work-gate.sh"]`
 */
export function gateScriptsReadOnNoop(manifest: HooksManifest, cap: HookSlotCap): string[] {
  const home = createInstalledUserHome();
  const payload = hookPayloadJson(cap.noopPayload, home);
  return commandsForSlot(manifest, cap.slot, cap.noopPayload).flatMap((command) => {
    const gateScripts = (command.command.match(HOOK_COMMAND_SCRIPTS)?.[1] ?? "").split(/\s+/).slice(1);
    const { stderr } = runBash(
      `OSTYPE='${HookShellOstype.GitBash}'; set -x; ${command.command}`,
      { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_PLUGIN_ROOT: toBashPathArg(PLUGIN_ROOT) },
      payload,
    );
    return [...stderr.matchAll(SOURCED_SCRIPT_TRACE)]
      .map((trace) => trace[1].split("/").pop() ?? "")
      .filter((scriptName) => gateScripts.includes(scriptName));
  });
}
