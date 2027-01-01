import { COMMAND_LAUNCHER_PROGRAMS, COMMAND_PREFIX_WORDS, SHELL_ASSIGNMENT } from "./constants.js";
import { directoryAtStep, isExistingDirectory, mentionsDirectoryMove } from "./directoryMove.js";
import { inlineShellScript, normalizeProgramName, splitShellCommands, splitShellSteps } from "./shellCommands.js";
import type { EarlierStep, LocatedCommand } from "./types.js";

/**
 * Every simple command a shell call runs, those in substitutions and in scripts handed to a shell included.
 * @param outerSteps - What runs before the script itself, when a command of the same call starts it.
 */
export function locateCommands(script: string, directory: string | undefined, outerSteps: EarlierStep[] = []): LocatedCommand[] {
  const steps = splitShellSteps(script);
  const stepKeys = new Set(steps.map(({ words }) => words.join("\0")));
  const own = steps.map(({ words }, index): LocatedCommand => {
    const stepDirectory = directoryAtStep(steps, index, directory, isExistingDirectory);
    return { words: words, earlierSteps: [...outerSteps, ...steps.slice(0, index)], ...(stepDirectory === undefined ? {} : { directory: stepDirectory }) };
  });
  const isInPlace = directory !== undefined && !mentionsDirectoryMove(script);
  const findStepsBefore = (words: string[]): EarlierStep[] => {
    const around = steps.findIndex((step) => words.every((word) => step.words.some((stepWord) => stepWord.includes(word))));
    return [...outerSteps, ...steps.slice(0, around < 0 ? undefined : around)];
  };
  const nested = splitShellCommands(script)
    .filter((words) => !stepKeys.has(words.join("\0")))
    .map((words): LocatedCommand => ({ words: words, earlierSteps: findStepsBefore(words), ...(isInPlace ? { directory: directory } : {}) }));
  return [...own, ...nested].flatMap((command) => {
    const program = command.words.findIndex((word) => !COMMAND_PREFIX_WORDS.includes(word) && !SHELL_ASSIGNMENT.test(word));
    const programWords = command.words.slice(Math.max(program, 0));
    const inline = programWords[0] === "eval" ? programWords.slice(1).join(" ") : inlineShellScript(programWords);
    if (inline === undefined) return [command];
    // A variable set for the nested shell alone reaches all it runs.
    const ownVariables = { words: command.words.filter((word, index) => index < program && SHELL_ASSIGNMENT.test(word)) };
    return [command, ...locateCommands(inline, command.directory, [...command.earlierSteps, ownVariables])];
  });
}

/** The command's words from the first of these programs on, past assignments and launchers; undefined when it runs none. */
export function wordsFromProgram(words: readonly string[], programs: readonly string[]): string[] | undefined {
  const start = words.findIndex((word) => !COMMAND_PREFIX_WORDS.includes(word) && !SHELL_ASSIGNMENT.test(word));
  if (start < 0) return undefined;
  const isProgram = (word: string): boolean => programs.includes(normalizeProgramName(word));
  if (isProgram(words[start])) return words.slice(start);
  if (!COMMAND_LAUNCHER_PROGRAMS.includes(normalizeProgramName(words[start]))) return undefined;
  const launched = words.findIndex((word, index) => index > start && isProgram(word));
  return launched < 0 ? undefined : words.slice(launched);
}
