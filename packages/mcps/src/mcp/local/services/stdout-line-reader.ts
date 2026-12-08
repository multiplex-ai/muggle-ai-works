/**
 * Build a stdout chunk consumer that tells the listener each whole line. A line split across chunks is read once
 * whole; an unterminated tail waits for the chunk that ends it.
 */
export function createStdoutLineReader(lineListener: (stdoutLine: string) => void): (stdoutChunk: string) => void {
  let unterminatedLine = "";
  return (stdoutChunk: string) => {
    const lines = (unterminatedLine + stdoutChunk).split("\n");
    unterminatedLine = lines.pop() ?? "";
    for (const stdoutLine of lines) {
      lineListener(stdoutLine);
    }
  };
}
