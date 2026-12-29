import { statSync } from "fs";
import { isAbsolute } from "path";
import {
  CONDITIONAL_SHELL_OPERATOR,
  DIRECTORY_CHANGE_COMMAND,
  DIRECTORY_MOVE_FLAGS,
  DIRECTORY_MOVE_PROGRAMS,
  GIT_BASH_DRIVE_PATH,
  SEQUENTIAL_SHELL_OPERATOR,
  SHELL_REDIRECTION,
  UNREADABLE_DESTINATION,
  WINDOWS_ABSOLUTE_PATH,
} from "./constants.js";
import { normalizeProgramName } from "./shellCommands.js";
import { resolveShellPath } from "./shellPath.js";
import type { DirectoryProbe, ShellStep } from "./types.js";

/** Whether a path is an existing directory on this machine. */
export const isExistingDirectory: DirectoryProbe = (path) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

/** Whether a step is a plain folder move: `cd`, `pushd`, `popd`, or a PowerShell equivalent, with nothing in front of it. */
export function isDirectoryMove(step: ShellStep): boolean {
  return DIRECTORY_MOVE_PROGRAMS.includes(normalizeProgramName(step.words[0]));
}

/** Whether a text runs, or may run, a folder move somewhere inside it. */
export function mentionsDirectoryMove(shellText: string): boolean {
  return DIRECTORY_CHANGE_COMMAND.test(shellText);
}

function readDestination(moveWords: readonly string[]): string | undefined {
  const redirectionAt = moveWords.findIndex((word) => SHELL_REDIRECTION.test(word));
  const operands = moveWords
    .slice(1, redirectionAt < 0 ? undefined : redirectionAt)
    .filter((word) => !DIRECTORY_MOVE_FLAGS.includes(word.toLowerCase()));
  const [destination] = operands;
  if (operands.length !== 1 || destination === "" || UNREADABLE_DESTINATION.test(destination)) return undefined;
  if (process.platform !== "win32" || !destination.startsWith("/")) return destination;
  // Any other rooted path, `/tmp` above all, names a Git Bash mount Node would look for on the current drive.
  const drivePath = GIT_BASH_DRIVE_PATH.exec(destination);
  return drivePath ? `${drivePath[1]}:/${drivePath[2] ?? ""}` : undefined;
}

// `a && cd X; b` runs b whether or not the move happened, so a conditional move holds only through further `&&`s.
function isMoveCertain(steps: readonly ShellStep[], moveIndex: number, stepIndex: number): boolean {
  const operatorsAfter = steps.slice(moveIndex + 1, stepIndex + 1).map((step) => step.operator);
  if (SEQUENTIAL_SHELL_OPERATOR.test(steps[moveIndex].operator)) {
    return CONDITIONAL_SHELL_OPERATOR.test(operatorsAfter[0]) || SEQUENTIAL_SHELL_OPERATOR.test(operatorsAfter[0]);
  }
  return (
    CONDITIONAL_SHELL_OPERATOR.test(steps[moveIndex].operator) &&
    operatorsAfter.every((operator) => CONDITIONAL_SHELL_OPERATOR.test(operator))
  );
}

/**
 * The directory a shell call stood in when it reached one of its steps: `startDirectory` when nothing before the step
 * moved it.
 *
 * Undefined whenever a move cannot be read for certain: a destination the shell computes, a folder that does not
 * exist, a move in a subshell, a pipe or a branch that may not have run. Callers must treat that as unknown and never
 * as the directory the call started in.
 */
export function directoryAtStep(
  steps: readonly ShellStep[],
  stepIndex: number,
  startDirectory: string | undefined,
  isDirectory: DirectoryProbe,
): string | undefined {
  const earlierSteps = steps.slice(0, stepIndex);
  const mayMove = (step: ShellStep): boolean => isDirectoryMove(step) || mentionsDirectoryMove(step.words.join(" "));
  if (!earlierSteps.some(mayMove)) return startDirectory;
  if (steps.slice(0, stepIndex + 1).some((step) => /[()]/.test(step.operator))) return undefined;

  let path = startDirectory;
  for (const [index, step] of earlierSteps.entries()) {
    if (!mayMove(step)) continue;
    if (!isDirectoryMove(step) || !isMoveCertain(steps, index, stepIndex)) return undefined;
    const destination = readDestination(step.words);
    if (destination === undefined) return undefined;
    const isRooted = isAbsolute(destination) || WINDOWS_ABSOLUTE_PATH.test(destination);
    if (!isRooted && path === undefined) return undefined;
    path = resolveShellPath(destination, path ?? "");
    if (!isDirectory(path)) return undefined;
  }
  return path;
}
