import { HARNESS_DRIVERS } from "../drivers/constants.js";
import { DEFAULT_SESSION_TIMEOUT_MS, HEADLESS_RUN_USAGE, HEADLESS_RUN_VALUE_FLAGS } from "./constants.js";
import type { IHeadlessRunArguments } from "./types.js";

function parsePositiveInteger (flag: string, flagValue: string | undefined): number {
  const parsedNumber = Number(flagValue);
  if (!Number.isInteger(parsedNumber) || parsedNumber < 1) throw new Error(`${flag} takes a positive integer. ${HEADLESS_RUN_USAGE}`);
  return parsedNumber;
}

function requireFlagValue (flag: string, flagValue: string | undefined): string {
  if (flagValue === undefined || flagValue.startsWith("--")) throw new Error(`${flag} takes a value. ${HEADLESS_RUN_USAGE}`);
  return flagValue;
}

/**
 * `harness-run`'s arguments. `--host` must name a harness whose driver runs headless sessions.
 * @throws On an unknown flag, a missing value, a bad number, or a harness with no headless driver.
 */
export function parseHeadlessRunArguments (argv: readonly string[]): IHeadlessRunArguments {
  const flagValues = new Map<string, string>();
  let isStoppedAtSkillOpen = false;
  for (let argIndex = 0; argIndex < argv.length; argIndex += 1) {
    const flag = argv[argIndex];
    if (flag === "--stop-at-skill-open") {
      isStoppedAtSkillOpen = true;
    } else if (HEADLESS_RUN_VALUE_FLAGS.includes(flag)) {
      argIndex += 1;
      flagValues.set(flag, flag === "--prompt" ? argv[argIndex] ?? "" : requireFlagValue(flag, argv[argIndex]));
    } else {
      throw new Error(`Unknown argument "${flag}". ${HEADLESS_RUN_USAGE}`);
    }
  }

  const headlessHostIds = HARNESS_DRIVERS.filter((driver) => driver.headlessSession).map((driver) => driver.hostId);
  const hostId = headlessHostIds.find((candidateHostId) => candidateHostId === flagValues.get("--host"));
  if (!hostId) throw new Error(`--host must be one of ${headlessHostIds.join(", ")}. ${HEADLESS_RUN_USAGE}`);
  const prompt = flagValues.get("--prompt");
  const workingDirectory = flagValues.get("--cwd");
  if (prompt === undefined || workingDirectory === undefined) throw new Error(HEADLESS_RUN_USAGE);

  const maxTurnsValue = flagValues.get("--max-turns");
  const timeoutValue = flagValues.get("--timeout-ms");
  const maxToolCallsValue = flagValues.get("--max-tool-calls");
  return {
    hostId: hostId,
    request: {
      prompt: prompt,
      ...(flagValues.has("--model") ? { model: flagValues.get("--model") } : {}),
      ...(maxTurnsValue !== undefined ? { maxTurns: parsePositiveInteger("--max-turns", maxTurnsValue) } : {}),
    },
    workingDirectory: workingDirectory,
    timeoutMs: timeoutValue !== undefined ? parsePositiveInteger("--timeout-ms", timeoutValue) : DEFAULT_SESSION_TIMEOUT_MS,
    stopRule: {
      isStoppedAtSkillOpen: isStoppedAtSkillOpen,
      ...(maxToolCallsValue !== undefined ? { maxToolCalls: parsePositiveInteger("--max-tool-calls", maxToolCallsValue) } : {}),
    },
  };
}
