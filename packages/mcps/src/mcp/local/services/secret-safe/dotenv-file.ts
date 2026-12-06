import * as fs from "node:fs";

/**
 * Read one key's value from a dotenv file (`KEY=value` lines; `export `, quotes and `#` comments allowed).
 * The last assignment of the key wins, as dotenv loaders apply them.
 * @param filePath - Path of the dotenv file.
 * @param fileKey - Key to read.
 * @returns The value, or undefined when the file does not assign the key.
 * @throws Error when the file cannot be read.
 */
export function readDotenvValue(filePath: string, fileKey: string): string | undefined {
  let assignedValue: string | undefined;
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^export\s+/, "");
    if (line === "" || line.startsWith("#")) {
      continue;
    }
    const separatorPosition = line.indexOf("=");
    if (separatorPosition <= 0 || line.slice(0, separatorPosition).trim() !== fileKey) {
      continue;
    }
    assignedValue = unquoteDotenvValue(line.slice(separatorPosition + 1).trim());
  }
  return assignedValue;
}

function unquoteDotenvValue(rawValue: string): string {
  const quote = rawValue[0];
  if ((quote === '"' || quote === "'") && rawValue.length >= 2) {
    const closingPosition = rawValue.indexOf(quote, 1);
    if (closingPosition > 0) {
      const quotedText = rawValue.slice(1, closingPosition);
      return quote === '"' ? quotedText.replace(/\\n/g, "\n") : quotedText;
    }
  }
  // An unquoted value ends at an inline comment.
  return rawValue.replace(/\s+#.*$/, "");
}
