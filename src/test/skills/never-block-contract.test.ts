/**
 * Layer 1 of the skill-gate eval: static contract lint.
 *
 * Pins the never-block rule: once a muggle-do cycle or a PR watcher is in play,
 * the session never asks. A choice only the user can make is a decision comment
 * on the PR, and no step of the cycle or the watcher instructs a
 * question-tool call.
 */

import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.resolve(__dirname, "../../../plugin/skills");
const NEVER_BLOCK_PATH = path.join(SKILLS_DIR, "_shared", "never-block.md");
const NEVER_BLOCK_LINK = "[`../_shared/never-block.md`](../_shared/never-block.md)";
const NEVER_ASK_DIRS = [path.join(SKILLS_DIR, "do"), path.join(SKILLS_DIR, "muggle-pr-followup")];
const ASK_TOOL = "question tool";
// "a question-tool call" names the same tool; scan it under the one spelling.
const ASK_TOOL_HYPHENATED = /question-tool/g;
const NEGATION_BEFORE_MENTION = /\b(no|never|nothing|not|without)\b/i;
const AUTO_TRACK_PATH = path.join(SKILLS_DIR, "muggle-pr-followup", "auto-track.md");

const read = (filePath: string): string => fs.readFileSync(filePath, "utf8");

/** Every markdown file under `directory`, recursively. */
function markdownFilesUnder(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return markdownFilesUnder(entryPath);
    return entry.name.endsWith(".md") ? [entryPath] : [];
  });
}

/**
 * Mentions of the ask tool whose sentence does not negate it before the mention.
 *
 * @returns One `<file>:<line>: <text>` entry per instructing mention.
 */
function instructingMentions(filePath: string): string[] {
  return read(filePath)
    .replace(ASK_TOOL_HYPHENATED, ASK_TOOL)
    .split("\n")
    .flatMap((line, lineIndex) => {
      const offenders: string[] = [];
      let mentionIndex = line.indexOf(ASK_TOOL);
      while (mentionIndex !== -1) {
        const lead = line.slice(0, mentionIndex);
        const sentenceStart = Math.max(lead.lastIndexOf(". "), lead.lastIndexOf(": "), lead.lastIndexOf("— "));
        if (!NEGATION_BEFORE_MENTION.test(lead.slice(sentenceStart + 1))) {
          offenders.push(`${path.relative(SKILLS_DIR, filePath)}:${lineIndex + 1}: ${line.trim()}`);
        }
        mentionIndex = line.indexOf(ASK_TOOL, mentionIndex + ASK_TOOL.length);
      }
      return offenders;
    });
}

describe("_shared/never-block.md — the rule", () => {
  const neverBlock = fs.existsSync(NEVER_BLOCK_PATH) ? read(NEVER_BLOCK_PATH) : "";

  it("exists", () => {
    expect(neverBlock.length).toBeGreaterThan(200);
  });

  it("turns a user-only choice into a decision in the owner's channel, ending the turn only on a posted line", () => {
    expect(neverBlock).toMatch(/becomes a \*\*decision\*\*, posted with `muggle decision post … --blocks <directive>`, which lands in the owner's channel \(\[decision channels\]\(decision-channels\.md\)\)/);
    expect(neverBlock).toMatch(/^\| A choice only the user can make \| `muggle decision post`, then end the turn when it prints a posted line\. /m);
    expect(neverBlock).not.toMatch(/`muggle decision post`, then end the turn\./);
    expect(neverBlock).toMatch(/No question tool outside the owner's chat channel, no closing line that ends in `\?` or starts with `needs input:`/);
    expect(neverBlock).toMatch(/An open decision blocks only its own work/);
  });

  it("acts on a non-posted line per the decision-channels rule, linked and not restated", () => {
    const decisionRow = neverBlock.split("\n").find((line) => line.startsWith("| A choice only the user can make |")) ?? "";

    expect(decisionRow).toContain("Any other line it prints is acted on per [decision channels](decision-channels.md).");
    expect(neverBlock).not.toContain("DECISION-CHAT");
  });

  it("treats a harness stop notice as no question: restart in the same turn", () => {
    expect(neverBlock).toMatch(/harness notice says background work — a watch loop, test run, background agent or local server — was stopped/);
    expect(neverBlock).toMatch(/never left stopped/);
    expect(neverBlock).toMatch(/Restart it in the same turn/);
  });

  it("says a Stop gate enforces the restart, released only by the user's own hold", () => {
    expect(neverBlock).toMatch(/a Stop gate holds the turn end until the work restarts/);
    expect(neverBlock).toMatch(/Only the user's own `HOLD REAPED WORK` keeps it stopped/);
  });

  it("waits for 2 GB free in the wait-for-free-memory.mjs helper when memory is still low", () => {
    expect(neverBlock).toMatch(
      /When free memory is still below 2 GB, start `node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/wait-for-free-memory\.mjs"` as a background command — it exits once free memory is back at 2 GB/,
    );
  });

  it("treats a background agent's interim notice as progress, not a result", () => {
    expect(neverBlock).toMatch(/interim notice .*Progress, not a result\. No reply; act only on its final report/);
  });

  it("puts the stack-lease queue position on the PR, not in the session", () => {
    expect(neverBlock).toMatch(/stack-lease queue .*\("queued, position N"\), not into session messages/);
  });

  it("falls back to a private MCP server over stdio when the Muggle MCP disconnects", () => {
    expect(neverBlock).toMatch(/MCP server disconnects .*private `muggle serve` .*stdio JSON-RPC.*Never a question/);
  });

  it("turns a permission denial into a decision", () => {
    expect(neverBlock).toMatch(/denied by permissions \| `muggle decision post` naming the command/);
  });

  it("keeps interactive skills with no PR in play free to ask", () => {
    expect(neverBlock).toMatch(/Interactive skills with no PR in play .* still ask/);
  });
});

describe("never-block.md — linked from the skills it governs", () => {
  it.each([
    ["muggle-do", "SKILL.md"],
    ["muggle-pr-followup", "SKILL.md"],
  ])("%s/%s links it", (skillDir, fileName) => {
    expect(read(path.join(SKILLS_DIR, skillDir, fileName))).toContain(NEVER_BLOCK_LINK);
  });
});

describe("the entry skills send decisions to the owner's channel", () => {
  const CHANNELS_LINK = "[decision channels](../_shared/decision-channels.md)";

  it.each([
    ["muggle-do", "SKILL.md"],
    ["muggle-pr-followup", "SKILL.md"],
  ])("%s/%s links the channel rule, scopes never-asking to the chat channel, and does not call a decision a PR comment", (skillDir, fileName) => {
    const entrySkill = read(path.join(SKILLS_DIR, skillDir, fileName));

    expect(entrySkill).toContain(CHANNELS_LINK);
    expect(entrySkill).toContain(`${NEVER_BLOCK_LINK}), except in the owner's chat channel`);
    expect(entrySkill).toContain("`muggle decision post`");
    expect(entrySkill).not.toMatch(/decision comment on the PR|waits for them on the PR|Decisions live on the PR/);
  });

  it("muggle-do posts every user decision to the owner's channel, not as a PR comment", () => {
    const muggleDo = read(path.join(SKILLS_DIR, "muggle-do", "SKILL.md"));

    expect(muggleDo).toMatch(/is posted with `muggle decision post` into the owner's channel \(\[decision channels\]\(\.\.\/_shared\/decision-channels\.md\)\)/);
    expect(muggleDo).not.toMatch(/as a decision comment/);
  });
});

describe("no cycle or watcher step instructs a question-tool call", () => {
  const files = NEVER_ASK_DIRS.flatMap(markdownFilesUnder);

  it("scans a non-trivial set of files", () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it("every mention says not to ask, except auto-track's picker guarded for a watching session", () => {
    const offenders = files.filter((filePath) => filePath !== AUTO_TRACK_PATH).flatMap(instructingMentions);
    expect(offenders).toEqual([]);
  });

  it("auto-track's picker yields to printed commands while the session watches an open PR", () => {
    const autoTrack = read(AUTO_TRACK_PATH);
    expect(instructingMentions(AUTO_TRACK_PATH)).toHaveLength(1);
    expect(autoTrack).toMatch(/While this session already watches an open PR, no picker: print the candidates, each with `muggle-pr-followup <pr-url>` to track it, and end the turn without a question/);
  });
});
