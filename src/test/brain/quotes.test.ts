import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "fs";
import { join } from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { MAX_DOCUMENT_BYTES, QUOTES_FOLDER_NAME } from "../../brain/documents/constants.js";
import { findQuotes, rememberWording } from "../../brain/documents/quotes.js";
import { findDocuments, readDocument } from "../../brain/documents/readDocuments.js";
import { BrainDocumentProblem } from "../../brain/documents/types.js";
import { createDocument } from "../../brain/documents/writeDocuments.js";
import { makeFolder, openFolder, writeFiles } from "./document-fixtures.js";

const sentence = "Refunds close after thirty days because the payment provider stops returning fees";
const nineWords = "refunds close after thirty days because the payment provider";

let dataDir: string;
let root: string;
beforeEach(() => {
  dataDir = join(makeFolder(), ".muggle-ai");
  root = makeFolder();
});

describe("long input", () => {
  it.each(["a.", "token:", "](", "sk-a", "a://b:", "bearer a"])("handles a megabyte of %j quickly, and refuses more", (seed) => {
    const text = seed.repeat(Math.floor(MAX_DOCUMENT_BYTES / seed.length));
    const startedAt = Date.now();
    createDocument(openFolder(root, dataDir), "a.md", text, "slot");
    findQuotes({ location: root, text: text, dataDir: dataDir });
    expect(Date.now() - startedAt).toBeLessThan(10_000);
    expect(() => findQuotes({ location: root, text: `${text}${seed.repeat(9)}`, dataDir: dataDir })).toThrow(/larger than/);
  });
});

describe("quotes", () => {
  it("passes nine words in a row and finds ten, however they are formatted", () => {
    rememberWording(root, `# Refunds\n\n${sentence}.`, dataDir);
    const find = (text: string, exemptText?: string): string[] =>
      findQuotes({ location: root, text: text, dataDir: dataDir, ...(exemptText ? { exemptText: exemptText } : {}) });
    expect(find(`We say ${nineWords} changes.`)).toEqual([]);
    expect(find(`We say **REFUNDS** close after\n> thirty days, because the [payment](https://acme.example) provider stops!`)).toEqual([`${nineWords} stops`]);
    expect(find(`${sentence}. New words here. ${sentence}`)).toHaveLength(2);
    expect(find(sentence, `The request: ${sentence}`)).toEqual([]);
    expect(findQuotes({ location: "/srv/other", text: sentence, dataDir: dataDir })).toEqual([]);
  });

  it("covers what was read, written and shown by a search", () => {
    writeFiles(root, { "a.md": sentence });
    const check = (act: (dataDir: string) => void): string[] => {
      const ownDataDir = join(makeFolder(), ".muggle-ai");
      act(ownDataDir);
      return findQuotes({ location: root, text: sentence, dataDir: ownDataDir });
    };
    expect(check((own) => openFolder(root, own))).toEqual([]);
    expect(check((own) => readDocument(openFolder(root, own), "a.md"))).toHaveLength(1);
    expect(check((own) => findDocuments(openFolder(root, own), "refunds"))).toHaveLength(1);
    expect(check((own) => createDocument(openFolder(root, own), "b.md", sentence, "slot"))).toHaveLength(1);
  });

  it("stores no readable text, and nothing new for the same document", () => {
    rememberWording(root, sentence, dataDir);
    const folder = join(dataDir, QUOTES_FOLDER_NAME);
    const [name, ...others] = readdirSync(folder);
    expect(others).toEqual([]);
    const contents = readFileSync(join(folder, name), "utf8");
    expect(contents).toMatch(/^[0-9a-f]{32}\n(?:[\w-]{12}\n)+$/);
    rememberWording(root, sentence, dataDir);
    expect(readFileSync(join(folder, name), "utf8")).toBe(contents);
  });

  it("does not show a document whose wording cannot be protected, nor pass a text it cannot check", () => {
    writeFiles(root, { "a.md": sentence });
    const brain = openFolder(root, dataDir);
    rememberWording(root, sentence, dataDir);
    const folder = join(dataDir, QUOTES_FOLDER_NAME);
    const [name] = readdirSync(folder);
    const blockedDataDir = join(makeFolder(), ".muggle-ai");
    mkdirSync(join(blockedDataDir, QUOTES_FOLDER_NAME, name), { recursive: true });
    expect(() => readDocument({ ...brain, dataDir: blockedDataDir }, "a.md")).toThrow(expect.objectContaining({ problem: BrainDocumentProblem.NotProtected }));
    expect(() => findQuotes({ location: root, text: sentence, dataDir: blockedDataDir })).toThrow();
    writeFileSync(join(folder, name), "");
    expect(() => findQuotes({ location: root, text: sentence, dataDir: dataDir })).toThrow(/damaged/);
  });
});
