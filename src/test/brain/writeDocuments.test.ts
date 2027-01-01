import { existsSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "fs";
import { join } from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { openBrain, openBrainWorktree } from "../../brain/documents/openBrain.js";
import { readDocument } from "../../brain/documents/readDocuments.js";
import { BrainDocumentProblem, type OpenBrain } from "../../brain/documents/types.js";
import { createDocument, replaceDocument } from "../../brain/documents/writeDocuments.js";
import { recordWrittenBySlot } from "../../brain/documents/writtenDocuments.js";
import { describeNewBrain } from "../../brain/setting/brainStore.js";
import { BrainKind, BrainResolutionStatus } from "../../brain/setting/types.js";
import { BRAIN_URL, commitAll, git, makeFolder, openFolder, readyAt, serveFrom, writeFiles } from "./document-fixtures.js";

const SLOT = "csv-export";
const PATH = "designs/csv-export.md";
const refusal = (problem: BrainDocumentProblem): unknown => expect.objectContaining({ problem: problem });

let dataDir: string;
let root: string;
let brain: OpenBrain;
const stored = (path = PATH): string => readFileSync(join(root, path), "utf8");

beforeEach(() => {
  dataDir = join(makeFolder(), ".muggle-ai");
  root = makeFolder();
  brain = openFolder(root, dataDir);
});

describe("creating", () => {
  it("writes the text as given, in folders it creates", () => {
    expect(createDocument(brain, PATH, "# Export\r\n", SLOT)).toEqual({ path: PATH, text: "# Export\r\n" });
    expect(stored()).toBe("# Export\r\n");
    expect(readdirSync(join(root, "designs"))).toEqual(["csv-export.md"]);
  });

  it("leaves a document that is already there, whoever wrote it", () => {
    writeFiles(root, { [PATH]: "theirs" });
    expect(() => createDocument(brain, PATH, "ours", SLOT)).toThrow(refusal(BrainDocumentProblem.AlreadyExists));
    expect(stored()).toBe("theirs");
    expect(() => replaceDocument(brain, { path: PATH, text: "theirs" }, "ours", SLOT)).toThrow(refusal(BrainDocumentProblem.NotOwned));
  });

  it.each(["../x.md", "/tmp/x.md", "designs/../../x.md", ".git/hooks/x.md", ".git./x.md", "GIT~1/x.md", ".g\u200cit/x.md", "designs/.../x.md", "designs/x.sh"])("refuses the path %s", (path) => {
    expect(() => createDocument(brain, path, "text", SLOT)).toThrow(refusal(BrainDocumentProblem.NotADocument));
  });

  it.skipIf(process.platform === "win32")("writes through no link", () => {
    const outside = makeFolder();
    symlinkSync(outside, join(root, "designs"));
    symlinkSync(join(outside, "new.md"), join(root, "dangling.md"));
    for (const path of [PATH, "designs/deeper/x.md", "dangling.md"]) {
      expect(() => createDocument(brain, path, "text", SLOT)).toThrow(refusal(BrainDocumentProblem.NotADocument));
    }
    expect(readdirSync(outside)).toEqual([]);
  });

  it("creates a brain folder the lookup allowed, but never brings back one that went missing", () => {
    const fresh = openFolder(join(root, "docs", "brain"), dataDir);
    expect(readDocument(fresh, PATH)).toBeUndefined();
    createDocument(fresh, PATH, "# Export", SLOT);
    expect(stored(`docs/brain/${PATH}`)).toBe("# Export");

    rmSync(root, { recursive: true });
    expect(() => createDocument(brain, PATH, "# Export", SLOT)).toThrow(refusal(BrainDocumentProblem.Unreachable));
    expect(existsSync(root)).toBe(false);
  });
});

describe("replacing", () => {
  it.each([["\r\n", "\uFEFF"], ["\n", ""]])("keeps line endings %j and byte order mark %j", (lineEnding, mark) => {
    const before = createDocument(brain, PATH, `${mark}# Export${lineEnding}old${lineEnding}`, SLOT);
    const other = lineEnding === "\n" ? "\r\n" : "\n";
    expect(replaceDocument(brain, before, `# Export${other}new${other}`, SLOT).text).toBe(stored());
    expect(stored()).toBe(`${mark}# Export${lineEnding}new${lineEnding}`);
    expect(readdirSync(join(root, "designs"))).toEqual(["csv-export.md"]);
  });

  it("refuses another slot, and never loses an edit made since the document was read", () => {
    const before = createDocument(brain, PATH, "one", SLOT);
    expect(() => replaceDocument(brain, before, "two", "other-slot")).toThrow(refusal(BrainDocumentProblem.NotOwned));
    writeFileSync(join(root, PATH), "edited by a person");
    expect(() => replaceDocument(brain, before, "two", SLOT)).toThrow(refusal(BrainDocumentProblem.Changed));
    expect(stored()).toBe("edited by a person");
    expect(readdirSync(join(root, "designs"))).toEqual(["csv-export.md"]);
  });
});

describe("keys and passwords", () => {
  const secrets = [
    "password: hunter2hunter2",
    "| API key | a1b2c3d4e5 |",
    "**DB_PASSWORD** = `Winter2024x`",
    "the password is Winter2024x",
    `ghp_${"a1".repeat(12)}`,
    `AKIA${"A1".repeat(8)}`,
    "postgres://app:s3cretpw@db.acme.example/x",
    "-----BEGIN RSA PRIVATE KEY-----",
  ];
  it.each(secrets)("refuses %s without repeating it", (secret) => {
    expect(() => createDocument(brain, PATH, `# Export\n\n${secret}\n`, SLOT)).toThrow(
      /^Line 3 looks like it holds a key or password, so nothing was written\. Say where the value is kept instead of writing it\.$/,
    );
    expect(existsSync(join(root, PATH))).toBe(false);
  });

  it.each(["Token: required on every request", "password: at least 12 characters", "token: <your-token-1>", "API key = ${ACME_KEY_1}", "See https://acme.example/reset-password/v2"])(
    "allows %s",
    (line) => {
      expect(createDocument(brain, PATH, line, SLOT).text).toBe(line);
    },
  );

  it("judges only new lines when replacing", () => {
    writeFiles(root, { [PATH]: "token: example12345\n" });
    recordWrittenBySlot(brain, PATH, SLOT);
    const before = { path: PATH, text: stored() };
    expect(replaceDocument(brain, before, `${before.text}Status: Implemented\n`, SLOT).text).toContain("Implemented");
  });
});

describe("a git brain", () => {
  it("is read-only when fetched, and written through a worktree of the same repository only", () => {
    writeFiles(root, { [PATH]: "# Export\n" });
    git(root, "init", "--quiet");
    commitAll(root);
    const opened = openBrain(readyAt(BrainKind.Git, BRAIN_URL), { dataDir: dataDir, runGit: serveFrom(root) });
    if (opened.status !== BrainResolutionStatus.Ready) throw new Error(opened.status);
    expect(() => createDocument(opened.brain, "a.md", "text", SLOT)).toThrow(refusal(BrainDocumentProblem.ReadOnly));

    const connection = describeNewBrain({ kind: BrainKind.Git, location: BRAIN_URL });
    git(root, "remote", "add", "origin", "git@github.com:acme/web.git");
    expect(() => openBrainWorktree(connection, root, dataDir)).toThrow(refusal(BrainDocumentProblem.Unreachable));
    git(root, "remote", "set-url", "origin", "git@github.com:acme/handbook.git");
    const worktree = join(makeFolder(), "update");
    git(root, "worktree", "add", "--quiet", "-b", "update", worktree);
    expect(() => openBrainWorktree(connection, join(worktree, "designs"), dataDir)).toThrow(refusal(BrainDocumentProblem.Unreachable));
    createDocument(openBrainWorktree(connection, worktree, dataDir), "decisions/a.md", "# A", SLOT);
    expect(readFileSync(join(worktree, "decisions/a.md"), "utf8")).toBe("# A");
    expect(existsSync(join(root, "decisions"))).toBe(false);
  });
});
