import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import { basename, join, relative, sep } from "path";
import { AUTHORING_NOTES_FILE_NAME, HOST_MAPPING_FILES, HOST_SPECIFIC_TOKENS, PLUGIN_DIR } from "./constants.js";
import type { HostSpecificMention } from "./types.js";

/** Every markdown file under a directory, as forward-slashed paths relative to the plugin directory. */
function markdownFilesUnder(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const entryPath = join(directory, entry);
    if (statSync(entryPath).isDirectory()) return markdownFilesUnder(entryPath);
    return entry.endsWith(".md") ? [relative(PLUGIN_DIR, entryPath).split(sep).join("/")] : [];
  });
}

/** Each line of a shipped skill or agent file that names a host's own tool instead of the neutral term. */
function findHostSpecificMentions(): HostSpecificMention[] {
  const shippedFiles = [...markdownFilesUnder(join(PLUGIN_DIR, "skills")), ...markdownFilesUnder(join(PLUGIN_DIR, "agents"))];
  return shippedFiles
    .filter((file) => !HOST_MAPPING_FILES.includes(file) && basename(file) !== AUTHORING_NOTES_FILE_NAME)
    .flatMap((file) =>
      readFileSync(join(PLUGIN_DIR, file), "utf-8")
        .split(/\r?\n/)
        .flatMap((text, index) =>
          HOST_SPECIFIC_TOKENS.filter((token) => token.pattern.test(text)).map((token) => ({
            file: file,
            line: index + 1,
            label: token.label,
            neutralTerm: token.neutralTerm,
            text: text.trim().slice(0, 160),
          })),
        ),
    );
}

describe("the slash-command lint", () => {
  const slashCommand = HOST_SPECIFIC_TOKENS.find((token) => token.label === "slash command")!;

  it.each(["Run `/muggle-do <goal>`", "Run `/muggle-test <url>`", "Run `/muggle-do other: x`"])("flags %s", (text) => {
    expect(slashCommand.pattern.test(text)).toBe(true);
  });

  it.each(["reply `/muggle <n>`", "reply `/muggle <id> <n>`", "reply `/muggle other: <text>`"])("lets the PR reply %s through", (text) => {
    expect(slashCommand.pattern.test(text)).toBe(false);
  });
});

describe("skills read the same in every host", () => {
  it("name tools and commands by their neutral terms, leaving host names to host-tool-equivalents.md", () => {
    const mentions = findHostSpecificMentions().map(
      (mention) => `${mention.file}:${mention.line} — ${mention.label} → write ${mention.neutralTerm}: ${mention.text}`,
    );
    expect(mentions).toEqual([]);
  });
});
