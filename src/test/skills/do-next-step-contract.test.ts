/**
 * Layer 1 of the skill-gate eval: static contract lint.
 *
 * Pins muggle-do's ending step (`do/next-step.md`) to the chat that ran it.
 * The sessions directory holds every chat's slots, so next steps drawn from the
 * whole directory surface work this chat never touched while saying nothing
 * about the work it did. The step reports this chat's work first, offers only
 * follow-ups that report shows, and keeps other chats behind one explicit option.
 * The next steps go on the PR as a closing comment; the session asks nothing.
 *
 * Teardown deletes the terminal slug's slot before this step runs, so that
 * slug's line comes from the record `do/cleanup.md` captured beforehand and
 * nothing is appended to the deleted slot's log. PRs the chat finished earlier
 * come from its ledger, since their slots are gone too.
 */

import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { headingAnchors, sectionBody } from "./helpers/markdown-sections";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DO_DIR = path.resolve(__dirname, "../../../plugin/skills/do");
const NEXT_STEP_PATH = path.join(DO_DIR, "next-step.md");

const NEXT_STEP = fs.readFileSync(NEXT_STEP_PATH, "utf8");
const INPUT = sectionBody(NEXT_STEP, /^## Input$/m);
const SCOPE = sectionBody(NEXT_STEP, /^## This chat's work$/m);
const PROCEDURE = sectionBody(NEXT_STEP, /^## Procedure$/m);
const STATUS_BLOCK = sectionBody(NEXT_STEP, /^## Status block$/m);
const CLOSING_COMMENT = sectionBody(NEXT_STEP, /^## Closing comment$/m);

describe("do/next-step.md — the terminal slug comes from a record, not its slot", () => {
  it("takes the terminal record alongside the slug and whether teardown ran", () => {
    expect(INPUT).toMatch(/^- `slug` — /m);
    expect(INPUT).toMatch(/^- `teardownRan` — /m);
    expect(INPUT).toMatch(/^- `terminalRecord` — .*\]\(cleanup\.md#terminal-record\), captured before teardown/m);
  });

  it("builds the terminal slug's line from the record, never from the slot on disk", () => {
    expect(STATUS_BLOCK).toMatch(/\*\*`<slug>`\*\* is built from `terminalRecord`, never from the slot on disk/);
  });

  it("takes the terminal slug's teardown note from the record", () => {
    expect(INPUT).toMatch(/^- `terminalRecord` — .*completed with its `teardown` note/m);
    expect(STATUS_BLOCK).toMatch(/Its teardown note is the record's `teardown`/);
  });

  it("draws left-over items from the terminal slug's and the ledger's records", () => {
    expect(STATUS_BLOCK).toMatch(/for `<slug>` and every ledger record, the record's `waivers`, `e2eFailing` and `escalatedReviewIds`/);
  });

  it("still reads this chat's terminal slots the ledger lacks from disk", () => {
    expect(STATUS_BLOCK).toMatch(/\*\*Other terminal slots\*\* \(`merged`, `closed`\) not in the ledger read `prs\.json` and `result\.md`/);
    expect(STATUS_BLOCK).toMatch(/cleanup line in `followup\.log`/);
  });
});

describe("do/next-step.md — PRs finished earlier come from the chat ledger", () => {
  it("counts the ledger's PRs as this chat's work", () => {
    expect(SCOPE).toMatch(/every PR in its \[chat ledger\]\(cleanup\.md#chat-ledger\) — PRs it finished, whose slots teardown may have deleted/);
  });

  it("lists each ledger PR once, from its record", () => {
    expect(STATUS_BLOCK).toMatch(/\*\*Finished PRs\*\* — the ledger's other records, each line built from its record and its `teardown` note/);
    expect(STATUS_BLOCK).toMatch(/A PR in the ledger is listed once, from the ledger, even while its slot is still on disk/);
  });

  it("appends nothing to a slot teardown cleared", () => {
    expect(PROCEDURE).toMatch(/both appends target `<slug>`'s `followup\.log` and are skipped once teardown's report marks `Session slot cleared` ✅/i);
  });
});

describe("do/next-step.md — scope is this chat", () => {
  it("identifies this chat's slots by owner.json against the running session id", () => {
    expect(SCOPE).toMatch(/identified by this session's id/);
    expect(SCOPE).toMatch(/owner\.json/);
    expect(SCOPE).toMatch(/reconcile\.md/);
  });

  it("narrows to the terminal slug alone when the session id is unavailable", () => {
    expect(SCOPE).toMatch(/id is unavailable, this chat's work is `<slug>` alone/i);
  });
});

describe("do/next-step.md — status before the next steps", () => {
  it("prints the status block, then posts the closing comment", () => {
    const statusIndex = PROCEDURE.indexOf("[status block](#status-block)");
    expect(statusIndex).toBeGreaterThan(-1);
    expect(statusIndex).toBeLessThan(PROCEDURE.indexOf("[closing comment](#closing-comment)"));
    expect(CLOSING_COMMENT).toMatch(/the status block first — options without it ask the user to decide blind/);
  });

  it("reports every PR of this chat's work, the terminal slug first", () => {
    expect(STATUS_BLOCK).toMatch(/one line per PR of this chat's work, `<slug>` first/i);
    for (const state of ["merged", "open", "blocked", "closed"]) {
      expect(STATUS_BLOCK).toMatch(new RegExp(`^  ${state} `, "m"));
    }
  });

  it("lists what this chat left unfinished", () => {
    expect(STATUS_BLOCK).toMatch(/^Left over:/m);
    expect(STATUS_BLOCK).toMatch(/\[E2E FAILING\]/);
  });

  it("keeps other chats out of the block", () => {
    expect(STATUS_BLOCK).toMatch(/no other chat's slot or ledger appears in the block/i);
  });
});

describe("do/next-step.md — never asks in the session", () => {
  it("links the never-block rule", () => {
    expect(NEXT_STEP).toMatch(/never asks in the session \(\[`\.\.\/_shared\/never-block\.md`\]/);
  });

  it("ends the turn on no question", () => {
    expect(PROCEDURE).toMatch(/post the \[closing comment\]\(#closing-comment\) on `<slug>`'s PR and print its link\. The turn ends there, on no question/);
  });

  it("asks nothing through the question tool or as text", () => {
    expect(CLOSING_COMMENT).toMatch(/it asks nothing, through the question tool or as text/);
    expect(CLOSING_COMMENT).toMatch(/The user's next message, whenever it comes, is a new instruction/);
    expect(NEXT_STEP).not.toMatch(/^## Selector$/m);
    expect(NEXT_STEP).not.toMatch(/ask with one question-tool call/);
  });
});

describe("do/next-step.md — closing comment", () => {
  it("is one signed top-level comment on the terminal slug's PR", () => {
    expect(CLOSING_COMMENT).toMatch(/One top-level comment on `<slug>`'s PR, signed with `--mode loop`/);
    expect(CLOSING_COMMENT).toMatch(/top-level-comment\.md/);
    expect(CLOSING_COMMENT).toMatch(/mr-note\.md/);
  });

  it("gives every next step the command that runs it", () => {
    expect(CLOSING_COMMENT).toMatch(/then the next steps, each with the command that runs it/);
    expect(CLOSING_COMMENT).toMatch(/`muggle-do cleanup slug=<slug>`/);
    expect(CLOSING_COMMENT).toMatch(/`muggle-pr-followup <pr-url> --resume`/);
    expect(CLOSING_COMMENT).toMatch(/`muggle-pr-followup adopt <slug>`/);
    expect(CLOSING_COMMENT).toMatch(/`muggle-do <task>` starts a fresh forward run/);
  });

  it("offers only follow-ups the status block shows", () => {
    expect(CLOSING_COMMENT).toMatch(/each naming the status-block line it acts on/i);
    expect(CLOSING_COMMENT).toMatch(/no generic suggestion, no other chat's PR/i);
  });

  it("links a blocked PR's open decision", () => {
    expect(CLOSING_COMMENT).toMatch(/unblock a `blocked` PR \(link its open decision\)/);
  });

  it("offers Clean up now only when teardown did not run", () => {
    expect(CLOSING_COMMENT).toMatch(/\*\*Clean up now\*\*.*when `teardownRan` is false/i);
  });

  it("lists other chats' work without adopting implicitly", () => {
    expect(CLOSING_COMMENT).toMatch(/\*\*Other chats' work\*\* — every unfinalized slot of another chat/);
    expect(CLOSING_COMMENT).toMatch(/No other chat has open work\./);
    expect(CLOSING_COMMENT).toMatch(/adopt\.md/);
    expect(CLOSING_COMMENT).toMatch(/listing adopts nothing/i);
  });

  it("orders this chat, then other chats, then a new task", () => {
    const thisChat = CLOSING_COMMENT.indexOf("**This chat's follow-ups**");
    const otherChats = CLOSING_COMMENT.indexOf("**Other chats' work**");
    const newTask = CLOSING_COMMENT.indexOf("**A new task**");
    expect(thisChat).toBeGreaterThan(-1);
    expect(otherChats).toBeGreaterThan(thisChat);
    expect(newTask).toBeGreaterThan(otherChats);
  });
});

describe("do/next-step.md — preserved behavior", () => {
  it("still advances silently while the plan has pending items", () => {
    expect(PROCEDURE).toMatch(/pending items remain\*\* → do not prompt/i);
  });

  it("logs the closing comment it posted", () => {
    expect(PROCEDURE).toMatch(/append `next-step: closing comment <url>` to `followup\.log`/i);
  });
});

describe("do/next-step.md — links resolve", () => {
  const links = [...NEXT_STEP.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1]);

  it.each(links)("%s", (link) => {
    const [relativePath, anchor] = link.split("#");
    const targetPath = relativePath ? path.resolve(DO_DIR, relativePath) : NEXT_STEP_PATH;
    expect(fs.existsSync(targetPath)).toBe(true);
    if (anchor) {
      expect(headingAnchors(fs.readFileSync(targetPath, "utf8"))).toContain(anchor);
    }
  });
});
