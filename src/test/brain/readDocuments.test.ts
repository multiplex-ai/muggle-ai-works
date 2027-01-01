import { chmodSync, mkdirSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "fs";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultGitRunner } from "../../brain/documents/gitRunner.js";
import { openBrain } from "../../brain/documents/openBrain.js";
import { findDocuments, readDocument } from "../../brain/documents/readDocuments.js";
import { GIT_COPIES_FOLDER_NAME, MAX_DOCUMENT_BYTES } from "../../brain/documents/constants.js";
import { BrainDocumentProblem, type GitRunner, type OpenBrain } from "../../brain/documents/types.js";
import { BrainSection } from "../../brain/map/types.js";
import { BrainKind, BrainResolutionStatus, BrainRule } from "../../brain/setting/types.js";
import { BRAIN_URL, commitAll, git, makeFolder, openFolder, readyAt, serveFrom, writeFiles } from "./document-fixtures.js";

const files = {
  "MUGGLE-BRAIN.md": "# Acme\n\n| Section | Path | Holds |\n| --- | --- | --- |\n| Decisions | `choices` | Why |\n",
  "choices/refunds.md": "# Refund window\r\n\r\nRefunds close after thirty days.\r\n",
  "choices/shipping.md": "# Shipping\n\nRefunds never cover shipping.\n",
  "facts/wide.md": Buffer.from([0xff, 0xfe, 0x41, 0x00]),
  "facts/huge.md": "x".repeat(MAX_DOCUMENT_BYTES + 1),
  "facts/table.csv": "refund window",
  "node_modules/kit/README.md": "refund window",
  ".hidden/note.md": "refund window",
};

let dataDir: string;
let root: string;

beforeEach(() => {
  dataDir = join(makeFolder(), ".muggle-ai");
  root = makeFolder();
});
afterEach(() => vi.unstubAllEnvs());

function makeRepository(): void {
  git(root, "init", "--quiet");
  writeFiles(root, files);
  commitAll(root);
}

function openGit(runGit: GitRunner = serveFrom(root)): OpenBrain {
  const opened = openBrain(readyAt(BrainKind.Git, BRAIN_URL), { dataDir: dataDir, runGit: runGit });
  if (opened.status !== BrainResolutionStatus.Ready) throw new Error(`The brain is ${opened.status}.`);
  return opened.brain;
}

describe.each([BrainKind.Folder, BrainKind.Git])("reading a %s brain", (kind) => {
  let brain: OpenBrain;
  beforeEach(() => {
    makeRepository();
    brain = kind === BrainKind.Folder ? openFolder(root, dataDir) : openGit();
  });

  it("reads the map, its sections and a document exactly as stored", () => {
    expect(brain.map?.name).toBe("Acme");
    expect(brain.sections[BrainSection.Decisions]).toBe("choices");
    expect(readDocument(brain, "./choices/refunds.md")).toEqual({ path: "choices/refunds.md", text: files["choices/refunds.md"] });
    expect(readDocument(brain, "choices/missing.md")).toBeUndefined();
  });

  it("finds documents by words, best first, and says some were not searched", () => {
    expect(findDocuments(brain, "REFUND window")).toEqual({
      hits: [
        { path: "choices/refunds.md", title: "Refund window", section: BrainSection.Decisions, excerpt: "# Refund window", lineNumber: 1 },
        { path: "choices/shipping.md", title: "Shipping", section: BrainSection.Decisions, excerpt: "Refunds never cover shipping.", lineNumber: 3 },
      ],
      isIncomplete: true,
    });
    expect(findDocuments(brain, "?!").hits).toEqual([]);
  });

  it.each(["../secret.md", "/etc/hosts.md", "choices/../../secret.md", "C:\\secret.md", ".git/config", "facts/table.csv"])("refuses %s", (path) => {
    expect(() => readDocument(brain, path)).toThrow(expect.objectContaining({ problem: BrainDocumentProblem.NotADocument }));
  });

  it("refuses a document that is too large or not text", () => {
    expect(() => readDocument(brain, "facts/huge.md")).toThrow(expect.objectContaining({ problem: BrainDocumentProblem.TooLarge }));
    expect(() => readDocument(brain, "facts/wide.md")).toThrow(expect.objectContaining({ problem: BrainDocumentProblem.NotText }));
  });
});

describe("opening", () => {
  it("never opens an unconfirmed candidate", () => {
    const runGit = vi.fn<GitRunner>();
    const ready = readyAt(BrainKind.Git, BRAIN_URL);
    const candidate = "brain" in ready ? ready.brain : undefined;
    expect(
      openBrain({ status: BrainResolutionStatus.Unconfirmed, rule: BrainRule.InstructionLine, namedPlace: BRAIN_URL, candidate: candidate }, { dataDir: dataDir, runGit: runGit }),
    ).toEqual({ status: BrainResolutionStatus.Unconfirmed });
    expect(runGit).not.toHaveBeenCalled();
  });

  it.skipIf(process.platform === "win32")("follows no link inside a folder brain", () => {
    const outside = makeFolder();
    writeFiles(outside, { "secret.md": "outside" });
    writeFiles(root, { "MUGGLE-BRAIN.md": "| Section | Path |\n| --- | --- |\n| Designs | linked |\n" });
    symlinkSync(outside, join(root, "linked"));
    symlinkSync(join(outside, "secret.md"), join(root, "note.md"));
    const brain = openFolder(root, dataDir);
    for (const path of [`${brain.sections[BrainSection.Designs]}/secret.md`, "note.md"]) {
      expect(() => readDocument(brain, path)).toThrow(expect.objectContaining({ problem: BrainDocumentProblem.NotADocument }));
    }
    expect(findDocuments(brain, "outside").hits).toEqual([]);
  });

  it.skipIf(process.platform === "win32")("refuses a root that was led elsewhere after opening, and reports one that vanished", () => {
    writeFiles(root, { "a.md": "a" });
    const brain = openFolder(root, dataDir);
    renameSync(root, `${root}-moved`);
    expect(() => readDocument(brain, "a.md")).toThrow(expect.objectContaining({ problem: BrainDocumentProblem.Unreachable }));
    symlinkSync(`${root}-moved`, root);
    expect(() => readDocument(brain, "a.md")).toThrow(expect.objectContaining({ problem: BrainDocumentProblem.NotADocument }));
  });
});

describe("a git brain", () => {
  it("sees a new commit, and leaves the source repository as it was", () => {
    makeRepository();
    openGit();
    writeFiles(root, { "choices/new.md": "# New" });
    commitAll(root);
    writeFiles(root, { "choices/draft.md": "# Uncommitted" });
    const state = (): string => git(root, "for-each-ref") + git(root, "status", "--porcelain") + readdirSync(join(root, ".git")).join();
    const before = state();
    const brain = openGit();
    expect(readDocument(brain, "choices/new.md")?.text).toBe("# New");
    expect(readDocument(brain, "choices/draft.md")).toBeUndefined();
    expect(state()).toBe(before);
  });

  it("is empty when the repository has no commits, and unreachable when git fails or runs out of time", () => {
    git(root, "init", "--quiet");
    expect(findDocuments(openGit(), "anything").hits).toEqual([]);
    for (const runGit of [serveFrom(join(root, "missing")), (): null => null]) {
      expect(openBrain(readyAt(BrainKind.Git, BRAIN_URL), { dataDir: dataDir, runGit: runGit })).toEqual({ status: BrainResolutionStatus.Unreachable });
    }
  });

  it("recovers from a lock an interrupted fetch left", () => {
    makeRepository();
    openGit();
    const copies = join(dataDir, GIT_COPIES_FOLDER_NAME);
    const [copy] = readdirSync(copies);
    writeFileSync(join(copies, copy, "refs", "muggle", "brain.lock"), "");
    writeFiles(root, { "choices/new.md": "# New" });
    commitAll(root);
    expect(readDocument(openGit(), "choices/new.md")?.text).toBe("# New");
  });

  it.skipIf(process.platform === "win32")("ignores links in the repository", () => {
    writeFiles(root, files);
    symlinkSync("/etc/hosts", join(root, "choices", "hosts.md"));
    git(root, "init", "--quiet");
    commitAll(root);
    expect(readDocument(openGit(), "choices/hosts.md")).toBeUndefined();
  });

  it.each(["--upload-pack=touch x", "ext::sh -c x", "file:///srv/x", "git://acme.example/x/y"])("never runs git for %s", (location) => {
    const runGit = vi.fn<GitRunner>();
    expect(openBrain(readyAt(BrainKind.Git, location), { dataDir: dataDir, runGit: runGit })).toEqual({ status: BrainResolutionStatus.Unreachable });
    expect(runGit).not.toHaveBeenCalled();
  });

  it.skipIf(process.platform === "win32")("runs none of the user's hooks and ignores a surrounding git command's variables", () => {
    makeRepository();
    const hooks = makeFolder();
    const marker = join(hooks, "ran");
    for (const hook of ["reference-transaction", "post-checkout"]) {
      writeFileSync(join(hooks, hook), `#!/bin/sh\ntouch '${marker}'\n`);
      chmodSync(join(hooks, hook), 0o755);
    }
    const templates = makeFolder();
    mkdirSync(join(templates, "hooks"));
    writeFileSync(join(hooks, "config"), `[core]\n\thooksPath = ${hooks}\n[init]\n\ttemplateDir = ${templates}\n`);
    vi.stubEnv("GIT_CONFIG_GLOBAL", join(hooks, "config"));
    vi.stubEnv("GIT_DIR", join(hooks, "nowhere"));
    expect(readDocument(openGit(), "choices/shipping.md")).toBeDefined();
    expect(readdirSync(hooks)).not.toContain("ran");
  });

  it("refuses a protocol that was not asked for", () => {
    makeRepository();
    const options = { cwd: root, timeoutMs: 10_000 };
    expect(defaultGitRunner(["ls-remote", "--", root], { ...options, protocols: "https:ssh" })?.exitCode).not.toBe(0);
    expect(defaultGitRunner(["ls-remote", "--", root], { ...options, protocols: "file" })?.exitCode).toBe(0);
    rmSync(root, { recursive: true, force: true });
  });
});
