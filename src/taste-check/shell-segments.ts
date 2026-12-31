/**
 * A command line's simple commands as words: split at control operators and whitespace outside quotes, quotes kept
 * on the words, redirections dropped.
 */

const CONTROL_OPERATOR_CHARACTERS: readonly string[] = [";", "|", "&", "\n"];

const REDIRECTION_WORD_PATTERN = /^(?:\d*|&)(?:>>?|<)/;

const BARE_REDIRECTION_OPERATOR_PATTERN = /^(?:\d*|&)(?:>>?|<)$/;

/**
 * The words of each simple command in a command line, in order.
 * @param command - The command line.
 * @returns One word list per simple command; a word keeps its quotes.
 *
 * Output shape: `[["ffmpeg", "-i", "in.mov", "out.mp4"], ["echo", "\"done\""]]`
 */
export function splitShellSegments(command: string): string[][] {
  const segments: string[][] = [];
  let segmentWords: string[] = [];
  let currentWord = "";
  let openQuote = "";
  const endWord = (): void => {
    if (currentWord) segmentWords.push(currentWord);
    currentWord = "";
  };
  const endSegment = (): void => {
    endWord();
    if (segmentWords.length > 0) segments.push(segmentWords);
    segmentWords = [];
  };
  for (let characterIndex = 0; characterIndex < command.length; characterIndex += 1) {
    const character = command[characterIndex];
    const nextCharacter = command[characterIndex + 1] ?? "";
    if (openQuote) {
      currentWord += character;
      if (character === "\\" && openQuote === '"') {
        currentWord += nextCharacter;
        characterIndex += 1;
      } else if (character === openQuote) {
        openQuote = "";
      }
      continue;
    }
    if (character === '"' || character === "'") {
      openQuote = character;
      currentWord += character;
    } else if (character === "\\" && nextCharacter === "\n") {
      endWord();
      characterIndex += 1;
    } else if (character === "\\") {
      currentWord += character + nextCharacter;
      characterIndex += 1;
    } else if (CONTROL_OPERATOR_CHARACTERS.includes(character) && !(character === "&" && (currentWord.endsWith(">") || nextCharacter === ">"))) {
      // An ampersand inside `2>&1` or `&>` belongs to the redirection, not a control operator.
      endSegment();
    } else if (/\s/.test(character)) {
      endWord();
    } else {
      currentWord += character;
    }
  }
  endSegment();
  return segments;
}

/**
 * A simple command's words without its redirections: an operator glued to its target, or a bare operator and the
 * word after it.
 * @param words - The simple command's words.
 * @returns The words left.
 */
export function dropShellRedirections(words: readonly string[]): string[] {
  const keptWords: string[] = [];
  for (let wordIndex = 0; wordIndex < words.length; wordIndex += 1) {
    const word = words[wordIndex];
    if (!REDIRECTION_WORD_PATTERN.test(word)) {
      keptWords.push(word);
    } else if (BARE_REDIRECTION_OPERATOR_PATTERN.test(word)) {
      wordIndex += 1;
    }
  }
  return keptWords;
}
