import { basename } from "path";
import {
  COMMAND_GROUP_WORDS,
  HERE_STRING_OPERATOR,
  HEREDOC_OPENER,
  POWERSHELL_HERE_STRING,
  SCRIPT_SHELL_FLAG,
  SCRIPT_SHELL_PROGRAMS,
  SHELL_ASSIGNMENT,
} from "./constants.js";
import type { ShellHeredoc, ShellStep } from "./types.js";

// The characters of the separators that start a new command: `a && b`, `a; b`, `a | b`, a newline, a subshell's brackets.
const SHELL_COMMAND_SEPARATOR = /[;&|\n()]/;

// A backslash escapes only the characters the shell gives meaning to, so a
// Windows path (`C:\Users\…`) keeps its separators.
const SHELL_ESCAPABLE_UNQUOTED = new Set([" ", "\t", "'", '"', "\\", "$", ";", "&", "|"]);

// A backslash that ends a line joins it to the next.
const LINE_CONTINUATION = /^\\\r?\n/;
const MAX_LINE_CONTINUATION_LENGTH = "\\\r\n".length;
const SHELL_ESCAPABLE_DOUBLE_QUOTED = new Set(['"', "\\", "$", "`"]);

/**
 * Reads one shell script, or one substitution inside it, into simple commands.
 *
 * What a substitution runs is kept apart from the script's own commands, since
 * a `cd` or an assignment inside it never reaches the commands around it.
 */
class ShellScriptReader {
  readonly commands: string[][] = [];
  readonly substitutedCommands: string[][] = [];
  readonly steps: ShellStep[] = [];
  private index: number;
  private words: string[] = [];
  private word = "";
  private isWordStarted = false;
  private commandStart = 0;
  private operator = "";
  private pendingHeredocs: ShellHeredoc[] = [];
  private isFedByHeredoc = false;

  constructor(
    private readonly script: string,
    start: number = 0,
  ) {
    this.index = start;
  }

  /**
   * Read up to `closer` at this reader's own nesting level, or to the end of the script.
   * @returns the index just past the closer.
   */
  read(closer?: ")"): number {
    let openBrackets = 0;
    while (this.index < this.script.length) {
      const character = this.script[this.index];
      if (closer !== undefined && character === closer && openBrackets === 0) {
        this.index += 1;
        break;
      }
      if (character === "(") openBrackets += 1;
      if (character === ")") openBrackets -= 1;
      this.readUnquoted(character);
    }
    this.endCommand();
    return this.index;
  }

  private readUnquoted(character: string): void {
    const nextCharacter = this.script[this.index + 1];
    if (character === "@" && !this.isWordStarted && this.readPowerShellHereString()) return;
    if (character === "<" && nextCharacter === "<" && this.readHeredocOpener()) return;
    if (this.script.startsWith(HERE_STRING_OPERATOR, this.index)) {
      this.append(HERE_STRING_OPERATOR, this.index + HERE_STRING_OPERATOR.length);
    } else if (character === "'") {
      const closingQuote = this.script.indexOf("'", this.index + 1);
      const end = closingQuote < 0 ? this.script.length : closingQuote;
      this.append(this.script.slice(this.index + 1, end), end + 1);
    } else if (character === '"') {
      this.readDoubleQuoted();
    } else if (character === "$" && nextCharacter === "(") {
      this.readSubstitution();
    } else if (character === "`") {
      this.readBacktickSubstitution();
    } else if (LINE_CONTINUATION.test(this.script.slice(this.index, this.index + MAX_LINE_CONTINUATION_LENGTH))) {
      this.index = this.script.indexOf("\n", this.index) + 1;
    } else if (character === "\\" && SHELL_ESCAPABLE_UNQUOTED.has(nextCharacter)) {
      this.append(nextCharacter, this.index + 2);
    } else if (character === "#" && !this.isWordStarted) {
      const lineEnd = this.script.indexOf("\n", this.index);
      this.index = lineEnd < 0 ? this.script.length : lineEnd;
    } else if (SHELL_COMMAND_SEPARATOR.test(character)) {
      this.endCommand();
      this.operator += character;
      this.index += 1;
      if (character === "\n") this.readPendingHeredocBodies();
    } else if (/\s/.test(character)) {
      this.endWord();
      this.index += 1;
    } else if (character === "{" && !this.isWordStarted && /\s/.test(nextCharacter ?? "")) {
      this.endCommand();
      this.index += 1;
    } else {
      this.append(character, this.index + 1);
    }
  }

  private readDoubleQuoted(): void {
    this.append("", this.index + 1);
    while (this.index < this.script.length) {
      const character = this.script[this.index];
      const nextCharacter = this.script[this.index + 1];
      if (character === '"') {
        this.index += 1;
        return;
      }
      if (character === "\\" && SHELL_ESCAPABLE_DOUBLE_QUOTED.has(nextCharacter)) {
        this.append(nextCharacter, this.index + 2);
      } else if (character === "$" && nextCharacter === "(") {
        this.readSubstitution();
      } else if (character === "`") {
        this.readBacktickSubstitution();
      } else {
        this.append(character, this.index + 1);
      }
    }
  }

  private readSubstitution(): void {
    const start = this.index;
    const substitution = new ShellScriptReader(this.script, start + 2);
    const end = substitution.read(")");
    this.substitutedCommands.push(...substitution.commands, ...substitution.substitutedCommands);
    this.append(this.script.slice(start, end), end);
  }

  // PowerShell escapes with a lone backtick, so one with no partner is an ordinary character.
  private readBacktickSubstitution(): void {
    const closingBacktick = this.script.indexOf("`", this.index + 1);
    if (closingBacktick < 0) {
      this.append("`", this.index + 1);
      return;
    }
    this.substitutedCommands.push(...splitShellCommands(this.script.slice(this.index + 1, closingBacktick)));
    this.append(this.script.slice(this.index, closingBacktick + 1), closingBacktick + 1);
  }

  private readPowerShellHereString(): boolean {
    POWERSHELL_HERE_STRING.lastIndex = this.index;
    const hereString = POWERSHELL_HERE_STRING.exec(this.script);
    if (!hereString) return false;
    this.append(hereString[2], this.index + hereString[0].length);
    return true;
  }

  private readHeredocOpener(): boolean {
    HEREDOC_OPENER.lastIndex = this.index;
    const opener = HEREDOC_OPENER.exec(this.script);
    const delimiter = opener?.groups?.quotedDelimiter ?? opener?.groups?.bareDelimiter;
    if (!opener || delimiter === undefined) return false;
    this.endWord();
    this.pendingHeredocs.push({ delimiter: delimiter, isIndented: opener[1] === "-", readerWords: this.words });
    this.isFedByHeredoc = true;
    this.index += opener[0].length;
    return true;
  }

  // A heredoc with no closing line may be a `<<` that only looked like one, so its text stays in the script.
  private readPendingHeredocBodies(): void {
    for (const heredoc of this.pendingHeredocs.splice(0)) {
      const bodyLines: string[] = [];
      let lineStart = this.index;
      while (lineStart < this.script.length) {
        const newline = this.script.indexOf("\n", lineStart);
        const lineEnd = newline < 0 ? this.script.length : newline;
        const line = this.script.slice(lineStart, lineEnd).replace(/\r$/, "");
        lineStart = lineEnd + 1;
        if ((heredoc.isIndented ? line.replace(/^\t+/, "") : line) !== heredoc.delimiter) {
          bodyLines.push(line);
          continue;
        }
        const bodyStart = this.index;
        this.index = Math.min(lineStart, this.script.length);
        if (isScriptShell(heredoc.readerWords)) {
          this.commands.push(...splitShellCommands(bodyLines.join("\n")));
          this.recordStep([bodyLines.join("\n")], bodyStart);
        }
        break;
      }
    }
  }

  private append(text: string, nextIndex: number): void {
    if (!this.isWordStarted && this.words.length === 0) this.commandStart = this.index;
    this.word += text;
    this.isWordStarted = true;
    this.index = nextIndex;
  }

  private endWord(): void {
    if (this.isWordStarted) this.words.push(this.word);
    this.word = "";
    this.isWordStarted = false;
  }

  private endCommand(): void {
    this.endWord();
    if (this.words.some((word) => !COMMAND_GROUP_WORDS.includes(word))) {
      this.commands.push(this.words);
      this.recordStep(this.words, this.commandStart, this.isFedByHeredoc);
    }
    this.words = [];
    this.isFedByHeredoc = false;
  }

  private recordStep(words: string[], startIndex: number, isFedByHeredoc = false): void {
    this.steps.push({ words: words, operator: this.operator, startIndex: startIndex, ...(isFedByHeredoc ? { isFedByHeredoc: true } : {}) });
    this.operator = "";
  }
}

function isScriptShell(commandWords: readonly string[]): boolean {
  const programWord = commandWords.find((word) => !SHELL_ASSIGNMENT.test(word));
  return programWord !== undefined && SCRIPT_SHELL_PROGRAMS.includes(normalizeProgramName(programWord));
}

/**
 * A shell command split into its simple commands, each as its words with quotes removed.
 *
 * A best-effort reading, not a shell: it follows quotes, separators, groups,
 * comments and heredocs, which is what the guardrails' command checks need. Text
 * the command only carries — a heredoc's body, a quoted string — is never listed
 * as a command, unless the heredoc feeds a shell. What a substitution runs is
 * listed after the script's own commands. Redirections pass through as words.
 *
 * Output shape: `splitShellCommands("cd /p && cat 'a b.md'")` → `[["cd", "/p"], ["cat", "a b.md"]]`
 */
export function splitShellCommands(command: string): string[][] {
  const script = new ShellScriptReader(command);
  script.read();
  return [...script.commands, ...script.substitutedCommands];
}

/**
 * The script's own simple commands in order, each with what separates it from the one before and where it starts.
 *
 * Unlike {@link splitShellCommands} it leaves substitutions and a heredoc-fed shell's script unsplit, since nothing
 * either one does to its working directory reaches the script around it.
 *
 * Output shape: `splitShellSteps("cd /p && ls")` →
 * `[{ words: ["cd", "/p"], operator: "", startIndex: 0 }, { words: ["ls"], operator: "&&", startIndex: 9 }]`
 */
export function splitShellSteps(command: string): ShellStep[] {
  const script = new ShellScriptReader(command);
  script.read();
  return script.steps;
}

/**
 * The script a shell is handed on its command line, or undefined when the command is not a shell given one.
 *
 * Output shape: `inlineShellScript(["bash", "-lc", "cd /p && ls"])` → `"cd /p && ls"`
 */
export function inlineShellScript(programWords: readonly string[]): string | undefined {
  if (!isScriptShell(programWords)) return undefined;
  const flagIndex = programWords.findIndex((word) => SCRIPT_SHELL_FLAG.test(word));
  return flagIndex < 0 ? undefined : programWords[flagIndex + 1];
}

/** A command word as the program it runs: no directory, lowercased, no `.exe`, so `C:\Git\bin\Cat.exe` is `cat`. */
export function normalizeProgramName(programWord: string): string {
  return basename(programWord.replaceAll("\\", "/")).toLowerCase().replace(/\.exe$/, "");
}
