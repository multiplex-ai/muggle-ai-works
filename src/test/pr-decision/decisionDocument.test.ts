import { describe, expect, it } from "vitest";
import {
  markDocumentDecisionAnswered,
  readDocumentDecisionChoice,
  removeDocumentDecision,
  renderDocumentDecisionBlock,
  upsertDocumentDecision,
} from "../../pr-decision/decisionDocument.js";
import { DecisionChannel, DecisionState, type DecisionRecord } from "../../pr-decision/types.js";

const DEADLINE_EPOCH_SECONDS = Date.parse("2026-12-02T18:00:00.000Z") / 1000;
const BRANCH = "users/me/fix-login";

const record: DecisionRecord = {
  state: DecisionState.Open,
  question: "Two E2E cases still fail. Proceed how?",
  options: ["Repair again", "Ship with [E2E FAILING]"],
  defaultOption: 2,
  defaultAfterEpochSeconds: DEADLINE_EPOCH_SECONDS,
  commentId: 0,
  choice: null,
  choiceText: null,
  answeredBy: null,
  answeredAtEpochSeconds: null,
  blocks: "e2e-decision",
  channel: DecisionChannel.SpecDocument,
  documentPath: "docs/specs/fix-login.md",
  fallbackFrom: null,
  fallbackReason: null,
  ticketIssueId: null,
  ticketIdentifier: null,
  ticketCommentId: null,
  ticketUrl: null,
  threadCommentIds: [],
};

const block = (decisionId: string = "e2e-repair"): string => renderDocumentDecisionBlock(record, decisionId, "fix-login", BRANCH);

describe("renderDocumentDecisionBlock", () => {
  it("lays out the block's exact copy", () => {
    expect(block()).toBe(
      [
        "<!-- muggle-decision:v1 id=e2e-repair slot=fix-login -->",
        "**Two E2E cases still fail. Proceed how?**",
        "",
        "- [ ] 1. Repair again",
        "- [ ] 2. Ship with [E2E FAILING]",
        "",
        "Blocks: e2e-decision",
        "Default: 2 — Ship with [E2E FAILING] (taken automatically after 2026-12-02T18:00:00.000Z)",
        "Answer by ticking one box in this file and committing it to `users/me/fix-login`, or reply `/muggle e2e-repair <n>` on the pull request.",
        "<!-- /muggle-decision id=e2e-repair -->",
      ].join("\n"),
    );
  });

  it("notes a fallback above the answer line", () => {
    const lines = renderDocumentDecisionBlock(
      { ...record, fallbackFrom: DecisionChannel.Chat, fallbackReason: "no one can answer in chat during this run" },
      "e2e-repair",
      "fix-login",
      BRANCH,
    ).split("\n");
    expect(lines.at(-3)).toBe("_Asked here because no one can answer in chat during this run._");
  });
});

describe("upsertDocumentDecision", () => {
  it("creates the Open decisions heading when absent", () => {
    expect(upsertDocumentDecision("# Fix login\n\nBody.\n", "e2e-repair", block())).toBe(
      `# Fix login\n\nBody.\n\n## Open decisions\n\n${block()}\n`,
    );
    expect(upsertDocumentDecision("", "e2e-repair", block())).toBe(`## Open decisions\n\n${block()}\n`);
  });

  it("appends to an existing Open decisions section, before the next heading", () => {
    const fileText = `# Fix login\n\n## Open decisions\n\n${block("first")}\n\n## Testing\n\nRun it.\n`;
    expect(upsertDocumentDecision(fileText, "e2e-repair", block())).toBe(
      `# Fix login\n\n## Open decisions\n\n${block("first")}\n\n${block()}\n\n## Testing\n\nRun it.\n`,
    );
  });

  it("ignores an Open decisions heading inside a code fence", () => {
    const fileText = "# Fix login\n\n```md\n## Open decisions\n```\n";
    expect(upsertDocumentDecision(fileText, "e2e-repair", block())).toBe(`${fileText}\n## Open decisions\n\n${block()}\n`);
  });

  it("upsert replaces a block by id and leaves the rest of the file byte-identical", () => {
    const before = "# Fix login\r\n\r\nIntro  \r\n\r\n## Open decisions\r\n\r\n";
    const after = "\r\n\r\n## Testing\r\n\tTabbed line\r\nno trailing newline";
    const original = `${before}${block().replace(/\n/g, "\r\n")}${after}`;
    const reworded = renderDocumentDecisionBlock({ ...record, question: "Reworded?" }, "e2e-repair", "fix-login", BRANCH);
    const updated = upsertDocumentDecision(original, "e2e-repair", reworded);
    expect(updated.startsWith(before)).toBe(true);
    expect(updated.endsWith(after)).toBe(true);
    expect(updated.slice(before.length, updated.length - after.length)).toBe(reworded.replace(/\n/g, "\r\n"));
  });
});

describe("readDocumentDecisionChoice", () => {
  const fileText = upsertDocumentDecision(upsertDocumentDecision("# Spec\n", "first", block("first")), "e2e-repair", block());

  it("one ticked box in the block is the answer; two are none", () => {
    expect(readDocumentDecisionChoice(fileText, "e2e-repair")).toBeNull();
    const oneTicked = fileText.replace(/(id=e2e-repair[\s\S]*?)- \[ \] 2\./, "$1- [x] 2.");
    expect(readDocumentDecisionChoice(oneTicked, "e2e-repair")).toBe(2);
    expect(readDocumentDecisionChoice(oneTicked, "first")).toBeNull();
    const twoTicked = oneTicked.replace(/(id=e2e-repair[\s\S]*?)- \[ \] 1\./, "$1- [X] 1.");
    expect(readDocumentDecisionChoice(twoTicked, "e2e-repair")).toBeNull();
  });

  it("reads nothing for an id with no block", () => {
    expect(readDocumentDecisionChoice(fileText, "no-such")).toBeNull();
  });
});

describe("markDocumentDecisionAnswered", () => {
  it("replaces the answer line with the choice and touches nothing else", () => {
    const fileText = upsertDocumentDecision("# Spec\n", "e2e-repair", block()).replace("- [ ] 2.", "- [x] 2.");
    const marked = markDocumentDecisionAnswered(fileText, "e2e-repair", 2, "Ship with [E2E FAILING]");
    expect(marked).toBe(
      fileText.replace(/^Answer by ticking one box in this file.*$/m, "Decided: 2 — Ship with [E2E FAILING]."),
    );
    expect(readDocumentDecisionChoice(marked, "e2e-repair")).toBe(2);
    expect(markDocumentDecisionAnswered(marked, "e2e-repair", 2, "Ship with [E2E FAILING]")).toBe(marked);
  });

  it("marks a free-text answer as other and leaves a file without the block alone", () => {
    const fileText = upsertDocumentDecision("# Spec\n", "e2e-repair", block());
    expect(markDocumentDecisionAnswered(fileText, "e2e-repair", null, "try staging")).toContain("Decided: other — try staging.");
    expect(markDocumentDecisionAnswered("# Spec\n", "e2e-repair", 1, "Repair again")).toBe("# Spec\n");
  });
});

describe("removeDocumentDecision", () => {
  it("undoes an append into the section and leaves the rest byte-identical", () => {
    const before = `# Fix login\r\n\r\n## Open decisions\r\n\r\n${block("first").replace(/\n/g, "\r\n")}\r\n\r\n## Testing\r\nRun it.`;
    const withBlock = upsertDocumentDecision(before, "e2e-repair", block());
    expect(withBlock).not.toBe(before);
    expect(removeDocumentDecision(withBlock, "e2e-repair")).toBe(before);
  });

  it("leaves an emptied Open decisions heading, and a file without the block alone", () => {
    const withBlock = upsertDocumentDecision("# Spec\n", "e2e-repair", block());
    expect(removeDocumentDecision(withBlock, "e2e-repair")).toBe("# Spec\n\n## Open decisions\n");
    expect(removeDocumentDecision("# Spec\n", "e2e-repair")).toBe("# Spec\n");
  });
});
