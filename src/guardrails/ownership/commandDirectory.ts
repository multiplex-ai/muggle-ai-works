import { resolve } from "path";
import { DIRECTORY_CHANGE_COMMAND } from "../constants.js";
import { inlineShellScript, normalizeProgramName, splitShellCommands } from "../shellCommands.js";
import { CHANGE_DIRECTORY_PROGRAMS, COMPUTED_DIRECTORY, GIT_BASH_PATH } from "./constants.js";

function isMove(commandWords: readonly string[]): boolean {
  return CHANGE_DIRECTORY_PROGRAMS.includes(normalizeProgramName(commandWords[0]));
}

function readDestination(commandWords: readonly string[]): string | undefined {
  const [destination, ...others] = commandWords.slice(1).filter((word) => !word.startsWith("-"));
  if (destination === undefined || others.length > 0 || COMPUTED_DIRECTORY.test(destination)) return undefined;
  const drivePath = process.platform === "win32" ? GIT_BASH_PATH.exec(destination) : null;
  return drivePath ? `${drivePath[1].toUpperCase()}:/${drivePath[2] ?? ""}` : destination;
}

/**
 * The directory a shell command did its work in: `cwd`, or where the `cd`s it opens with lead.
 *
 * Undefined when a move cannot be read as written or comes after other work, since which directory the work ran in
 * is then a guess.
 */
export function resolveCommandDirectory(command: string, cwd: string | undefined): string | undefined {
  const commands = splitShellCommands(command);
  if (commands.some((commandWords) => DIRECTORY_CHANGE_COMMAND.test(inlineShellScript(commandWords) ?? ""))) return undefined;
  if (!DIRECTORY_CHANGE_COMMAND.test(command)) return cwd;
  const firstWorkIndex = commands.findIndex((commandWords) => !isMove(commandWords));
  const moves = commands.slice(0, firstWorkIndex < 0 ? undefined : firstWorkIndex);
  if (moves.length === 0 || moves.length < commands.filter(isMove).length) return undefined;
  let directory = cwd ?? "";
  for (const move of moves) {
    const destination = readDestination(move);
    if (destination === undefined) return undefined;
    directory = resolve(directory, destination);
  }
  return directory;
}
