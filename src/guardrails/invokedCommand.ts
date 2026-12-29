import { COMMAND_LAUNCHER_PROGRAMS, COMMAND_PREFIX_WORDS, SHELL_ASSIGNMENT } from "./constants.js";
import { inlineShellScript, normalizeProgramName, splitShellCommands } from "./shellCommands.js";

/**
 * Whether a shell command runs any of the target commands, each given by its first words (`["gh", "pr", "merge"]`).
 *
 * Judged per simple command by what it runs, never by the text: a heredoc
 * fixture, a search pattern or a commit message naming the target does not count.
 */
export function invokesCommand(shellCommand: string, targetCommands: readonly (readonly string[])[]): boolean {
  return splitShellCommands(shellCommand).some((commandWords) => {
    const programIndex = commandWords.findIndex((word) => !COMMAND_PREFIX_WORDS.includes(word) && !SHELL_ASSIGNMENT.test(word));
    if (programIndex < 0) return false;
    const programWords = commandWords.slice(programIndex);
    if (runsTarget(programWords, targetCommands)) return true;
    const program = normalizeProgramName(programWords[0]);
    if (program === "eval") return invokesCommand(programWords.slice(1).join(" "), targetCommands);
    // A launcher's own options come first and their arity varies, so the launched command is looked for at every operand.
    return (
      COMMAND_LAUNCHER_PROGRAMS.includes(program) &&
      programWords.some((_word, operandIndex) => runsTarget(programWords.slice(operandIndex), targetCommands))
    );
  });
}

function runsTarget(programWords: readonly string[], targetCommands: readonly (readonly string[])[]): boolean {
  const script = inlineShellScript(programWords);
  if (script !== undefined) return invokesCommand(script, targetCommands);
  const invokedWords = [normalizeProgramName(programWords[0]), ...programWords.slice(1)];
  return targetCommands.some((targetWords) => targetWords.every((word, wordIndex) => invokedWords[wordIndex] === word));
}
