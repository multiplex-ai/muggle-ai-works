import { mkdirSync, readdirSync, writeFileSync } from "fs";
import { join } from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_DOCUMENT_BYTES, QUOTES_FOLDER_NAME } from "../../brain/documents/constants.js";
import { defaultGitRunner } from "../../brain/documents/gitRunner.js";
import { rememberWording } from "../../brain/documents/quotes.js";
import { checkLeak } from "../../brain/leak/checkLeak.js";
import { describeLeakCheck } from "../../brain/leak/describeLeak.js";
import { readRequestWording } from "../../brain/leak/exemptText.js";
import { readPushContents } from "../../brain/leak/pushContents.js";
import { LeakKind, LeakOutcome, TextKind, type LeakCheck, type LeakDeps, type LeakRequest } from "../../brain/leak/types.js";
import { describeNewBrain, saveDefaultBrain, saveRepositoryBrain } from "../../brain/setting/brainStore.js";
import { BRAIN_SETTING_FILE_NAME } from "../../brain/setting/constants.js";
import { BrainKind } from "../../brain/setting/types.js";
import type { CommandRunner } from "../../watch/types.js";
import { BRAIN_URL, commitAll, git, makeFolder, writeFiles } from "./document-fixtures.js";

const WEB = "github.com/acme/web";
const API = "github.com/acme/api";
const BRAIN = "github.com/acme/handbook";
const sentence = "Refunds close after thirty days because the payment provider stops returning fees";
const nineWords = "refunds close after thirty days because the payment provider";

let dataDir: string;
let home: string;
let cwd: string;
let visibilities: Record<string, string>;
let runCommand: ReturnType<typeof vi.fn<CommandRunner>>;
let deps: LeakDeps;

beforeEach(() => {
  home = makeFolder();
  dataDir = join(home, ".muggle-ai");
  cwd = makeFolder();
  git(cwd, "init", "--quiet", "-b", "main");
  git(cwd, "remote", "add", "origin", "https://github.com/acme/web.git");
  visibilities = { "acme/web": "public", "acme/api": "private", "acme/handbook": "private" };
  runCommand = vi.fn<CommandRunner>((_executable, args) => {
    const visibility = visibilities[args[3].replace("repos/", "")];
    return visibility === undefined ? { exitCode: 1, stdout: "" } : { exitCode: 0, stdout: `${visibility}\n` };
  });
  deps = { dataDir: dataDir, homeDirectory: home, nowMs: () => 1_000, runCommand: runCommand, runGit: defaultGitRunner };
});

const connectGit = (name?: string): void => {
  const brain = describeNewBrain({ kind: BrainKind.Git, location: BRAIN_URL });
  saveDefaultBrain({ ...brain, ...(name === undefined ? {} : { name: name }) }, dataDir);
};
const connectFolder = (location: string): void => saveDefaultBrain(describeNewBrain({ kind: BrainKind.Folder, location: location }), dataDir);
const check = (text: string, overrides: Partial<LeakRequest> = {}, kind = TextKind.Prose): LeakCheck =>
  checkLeak({ cwd: cwd, targets: [{ repositoryKey: WEB }], texts: [{ label: "the body", text: text, kind: kind }], ...overrides }, deps);
const kindsIn = (result: LeakCheck): LeakKind[] => (result.outcome === LeakOutcome.Refused ? result.findings.map((finding) => finding.kind) : []);

describe("naming a git brain", () => {
  beforeEach(() => connectGit());

  it.each([
    "https://github.com/acme/handbook",
    "See https://github.com/Acme/Handbook/pull/3#note.",
    "git@github.com:acme/handbook.git",
    "ssh://git@ssh.github.com:443/acme/handbook.git",
    "gh api repos/acme/handbook/pulls",
    "https://api.github.com/repos/acme/handbook",
    "(acme/handbook#12)",
    "acme%2Fhandbook",
    "git@work-alias:acme/handbook",
  ])("refuses %s", (text) => {
    expect(kindsIn(check(text, {}, TextKind.Code))).toEqual([LeakKind.Location]);
  });

  it.each(["Update the handbook", "acme/handbook-ui", "acme/handbook.github.io", "packages/acme/handbook/index.ts", "@acme/handbook", "github.com/acme/web"])(
    "passes %s without asking any host",
    (text) => {
      expect(check(text)).toEqual({ outcome: LeakOutcome.Clear });
      expect(runCommand).not.toHaveBeenCalled();
    },
  );

  it("matches a name of two or more telling words only", () => {
    connectGit("Acme Field Guide");
    expect(kindsIn(check("As the acme-field guide says"))).toEqual([LeakKind.Name]);
    expect(check("An acme field guidebook").outcome).toBe(LeakOutcome.Clear);
    connectGit("Design docs");
    expect(check("Update the design docs").outcome).toBe(LeakOutcome.Clear);
  });
});

describe("naming a folder brain", () => {
  it("refuses its path in any spelling", () => {
    const folder = join(home, "Acme Notes", "product");
    mkdirSync(folder, { recursive: true });
    connectFolder(folder);
    for (const text of [folder, `${folder}/designs/a.md`, "~/Acme Notes/product", "$HOME/Acme\\ Notes/product", "~\\Acme Notes\\product", `file://${encodeURI(folder)}`]) {
      expect(kindsIn(check(text, {}, TextKind.Code))).toEqual([LeakKind.Location]);
    }
    for (const text of [`${folder}-2`, `/other${folder}`, "Acme Notes/product", "product"]) expect(check(text).outcome).toBe(LeakOutcome.Clear);
  });
});

describe("quoting", () => {
  beforeEach(() => {
    connectGit();
    rememberWording(BRAIN_URL, sentence, dataDir);
  });

  it("passes nine words, refuses ten in prose, and ignores them in code", () => {
    expect(check(nineWords).outcome).toBe(LeakOutcome.Clear);
    expect(kindsIn(check(`${nineWords} stops`))).toEqual([LeakKind.Quote]);
    expect(check(`${nineWords} stops`, {}, TextKind.Code).outcome).toBe(LeakOutcome.Clear);
  });

  it("lets the user's own request through, but not what was relied on", () => {
    expect(check(sentence, { exemptText: sentence }).outcome).toBe(LeakOutcome.Clear);
    const sessions = makeFolder();
    writeFiles(sessions, {
      "export/state.md": `- Working tree: ${cwd}\n`,
      "export/requirements.md": `**Goal:** Close refunds.\n\n**Relied on:** ${sentence}\n`,
      "other/state.md": "- Working tree: /srv/elsewhere\n",
      "other/requirements.md": sentence,
    });
    expect(readRequestWording(cwd, sessions).trim()).toBe("**Goal:** Close refunds.");
    expect(readRequestWording(cwd, join(sessions, "missing"))).toBe("");
  });

  it("refuses when the record is unreadable or the text too large, unless the target is private", () => {
    const tooLarge = "a ".repeat(MAX_DOCUMENT_BYTES);
    expect(check(tooLarge).outcome).toBe(LeakOutcome.Unchecked);
    expect(check(tooLarge, { targets: [{ repositoryKey: API }] }).outcome).toBe(LeakOutcome.Clear);
    const [record] = readdirSync(join(dataDir, QUOTES_FOLDER_NAME));
    writeFileSync(join(dataDir, QUOTES_FOLDER_NAME, record), "");
    expect(check("Nothing private").outcome).toBe(LeakOutcome.Unchecked);
    writeFileSync(join(dataDir, BRAIN_SETTING_FILE_NAME), "{");
    const damaged = check("Nothing private");
    expect(damaged.outcome).toBe(LeakOutcome.Unchecked);
    expect(describeLeakCheck(damaged)).toMatch(/could not finish.*brain\.json cannot be read/);
  });
});

describe("where it is published", () => {
  beforeEach(() => connectGit());
  const mention = "acme/handbook";

  it("refuses public and unknown targets, and any one of several", () => {
    for (const targets of [[{ repositoryKey: WEB }], [{ repositoryKey: "github.com/acme/unseen" }], [{}], [], [{ repositoryKey: API }, { repositoryKey: WEB }]]) {
      expect(check(mention, { targets: targets }).outcome).toBe(LeakOutcome.Refused);
    }
  });

  it("allows private and internal targets and the brain itself, asking afresh each time", () => {
    expect(check(mention, { targets: [{ repositoryKey: API }] }).outcome).toBe(LeakOutcome.Clear);
    expect(check(mention, { targets: [{ repositoryKey: BRAIN }] }).outcome).toBe(LeakOutcome.Clear);
    visibilities["acme/api"] = "internal";
    expect(check(mention, { targets: [{ repositoryKey: API }] }).outcome).toBe(LeakOutcome.Clear);
    visibilities["acme/api"] = "public";
    expect(check(mention, { targets: [{ repositoryKey: API }] }).outcome).toBe(LeakOutcome.Refused);
  });

  it("never blocks for a public brain, but does for one of unknown visibility", () => {
    visibilities["acme/handbook"] = "public";
    expect(check(mention).outcome).toBe(LeakOutcome.Clear);
    delete visibilities["acme/handbook"];
    expect(check(mention).outcome).toBe(LeakOutcome.Refused);
  });

  it("guards a brain connected to another repository, and passes everything with none", () => {
    saveDefaultBrain({ kind: BrainKind.None }, dataDir);
    saveRepositoryBrain(API, describeNewBrain({ kind: BrainKind.Git, location: BRAIN_URL }), dataDir);
    expect(check(mention).outcome).toBe(LeakOutcome.Refused);
    saveRepositoryBrain(API, { kind: BrainKind.None }, dataDir);
    expect(check(mention).outcome).toBe(LeakOutcome.Clear);
  });

  it("treats a folder the public repository publishes as public, unless it holds something not committed", () => {
    const folder = join(cwd, "docs", "brain");
    mkdirSync(folder, { recursive: true });
    connectFolder(folder);
    rememberWording(folder, sentence, dataDir);
    expect(check(sentence).outcome).toBe(LeakOutcome.Refused);
    writeFiles(folder, { "a.md": "A\n" });
    commitAll(cwd);
    writeFiles(folder, { ".DS_Store": "x" });
    expect(check(sentence).outcome).toBe(LeakOutcome.Clear);
    writeFiles(folder, { "a.md": "Changed\n" });
    expect(check(sentence).outcome).toBe(LeakOutcome.Refused);
    git(folder, "add", ".");
    expect(check(sentence).outcome).toBe(LeakOutcome.Refused);
    git(folder, "reset", "--hard", "--quiet");
    expect(check(sentence).outcome).toBe(LeakOutcome.Clear);
    writeFiles(folder, { "draft.md": "B\n" });
    expect(check(sentence).outcome).toBe(LeakOutcome.Refused);
    writeFiles(cwd, { ".gitignore": "draft.md\n" });
    expect(check(sentence).outcome).toBe(LeakOutcome.Refused);
  });

  it("keeps a public repository's folder out of other public places until every commit to it is pushed", () => {
    const folder = join(cwd, "docs", "brain");
    writeFiles(folder, { "a.md": "A\n" });
    commitAll(cwd);
    connectFolder(folder);
    rememberWording(folder, sentence, dataDir);
    visibilities["acme/site"] = "public";
    const site = { targets: [{ repositoryKey: "github.com/acme/site" }] };
    expect(check(sentence, site).outcome).toBe(LeakOutcome.Refused);
    git(cwd, "update-ref", "refs/remotes/origin/main", "HEAD");
    expect(check(sentence, site).outcome).toBe(LeakOutcome.Clear);
    writeFiles(folder, { "b.md": "B\n" });
    commitAll(cwd);
    expect(check(sentence, site).outcome).toBe(LeakOutcome.Refused);
    expect(check(sentence).outcome).toBe(LeakOutcome.Clear);
  });

  it("tells what matched, where, and why the target counts as public", () => {
    expect(describeLeakCheck(check(mention))).toBe(
      [
        "Not published: this would give away the user's private knowledge base, and github.com/acme/web is public.",
        '- the body says where the knowledge base is: "acme/handbook"',
        "Reword these parts, in unpushed commits too, and try again. Do not skip this check or publish another way.",
      ].join("\n"),
    );
    expect(describeLeakCheck(check(mention, { targets: [{}] }))).toContain("the target may be public");
    expect(describeLeakCheck(check("fine"))).toBeUndefined();
  });
});

describe("a push", () => {
  const push = (request: { remote?: string; revisions?: string[] } = {}): LeakCheck => {
    const contents = readPushContents({ cwd: cwd, ...request }, deps);
    return checkLeak({ cwd: cwd, ...contents }, deps);
  };
  beforeEach(() => {
    connectGit();
    rememberWording(BRAIN_URL, sentence, dataDir);
    writeFiles(cwd, { "README.md": `Old: acme/handbook\n${sentence}\n` });
    commitAll(cwd);
    git(cwd, "update-ref", "refs/remotes/origin/main", "HEAD");
  });

  it("reads only what the remote does not have, and only added lines", () => {
    expect(push()).toEqual({ outcome: LeakOutcome.Clear });
    writeFiles(cwd, { "README.md": "New\n" });
    commitAll(cwd);
    expect(push()).toEqual({ outcome: LeakOutcome.Clear });
  });

  it("finds a message, an added line, a file name and a branch name", () => {
    git(cwd, "checkout", "--quiet", "-b", "acme/handbook");
    writeFiles(cwd, { "docs/a b.md": `Intro\n${sentence}\n`, "src/a.ts": `// ${sentence}\n`, "acme/handbook.git/x.ts": "x\n" });
    git(cwd, "add", "-A");
    git(cwd, "commit", "--quiet", "-m", "Add export", "-m", "Follows acme/handbook#4");
    const result = push();
    expect(result.outcome === LeakOutcome.Refused && result.findings.map(({ kind, label }) => `${kind}: ${label.replace(/commit \w{7,}/, "commit X")}`)).toEqual([
      "location: the branch name",
      "location: the message of commit X",
      "location: a file name (commit X)",
      "quote: docs/a b.md (commit X)",
    ]);
  });

  it("finds a line a later commit removed, and one a merge added", () => {
    writeFiles(cwd, { "a.ts": "// acme/handbook\n" });
    commitAll(cwd);
    writeFiles(cwd, { "a.ts": "//\n" });
    commitAll(cwd);
    expect(kindsIn(push())).toEqual([LeakKind.Location]);

    git(cwd, "reset", "--quiet", "--hard", "origin/main");
    git(cwd, "checkout", "--quiet", "-b", "side");
    writeFiles(cwd, { "b.ts": "side\n" });
    commitAll(cwd);
    git(cwd, "checkout", "--quiet", "main");
    writeFiles(cwd, { "b.ts": "main\n" });
    commitAll(cwd);
    expect(() => git(cwd, "merge", "side")).toThrow();
    writeFiles(cwd, { "b.ts": "// acme/handbook\n" });
    commitAll(cwd);
    expect(kindsIn(push())).toEqual([LeakKind.Location]);
  });

  it("reads the commits whatever the user's diff settings are", () => {
    for (const [name, value] of [["diff.noprefix", "true"], ["diff.external", "false"], ["color.ui", "always"], ["diff.mnemonicPrefix", "true"]]) git(cwd, "config", name, value);
    writeFiles(cwd, { "b.md": `${sentence}\n` });
    commitAll(cwd);
    expect(kindsIn(push())).toEqual([LeakKind.Quote]);
  });

  it("is not blinded by attributes, a zero byte, or a file with no lines", () => {
    writeFiles(cwd, { ".gitattributes": "*.md -diff\n*.ts binary\n", "b.md": `${sentence}\n` });
    commitAll(cwd);
    expect(kindsIn(push())).toEqual([LeakKind.Quote]);
    git(cwd, "reset", "--quiet", "--hard", "origin/main");
    writeFiles(cwd, { "a.bin": "x\0y\0z\n", "z.ts": "// acme/handbook\n", "wide.ts": Buffer.from("// acme/handbook\n", "utf16le") });
    commitAll(cwd);
    expect(kindsIn(push())).toEqual([LeakKind.Location, LeakKind.Location]);
    git(cwd, "reset", "--quiet", "--hard", "origin/main");
    writeFiles(cwd, { "acme/handbook.git/empty": "" });
    commitAll(cwd);
    expect(kindsIn(push())).toEqual([LeakKind.Location]);
    git(cwd, "update-ref", "refs/remotes/origin/main", "HEAD");
    git(cwd, "rm", "--quiet", "acme/handbook.git/empty");
    git(cwd, "commit", "--quiet", "-m", "Remove");
    expect(push()).toEqual({ outcome: LeakOutcome.Clear });
  });

  it("reads everything when a remote pushes elsewhere than it fetches from", () => {
    git(cwd, "config", "remote.origin.pushurl", "https://github.com/acme/site.git");
    expect(kindsIn(push())).toEqual([LeakKind.Location, LeakKind.Quote]);
    expect(kindsIn(push({ remote: "https://github.com/acme/site" }))).toEqual([LeakKind.Location, LeakKind.Quote]);
    expect(push({ remote: "https://github.com/acme/web" })).toEqual({ outcome: LeakOutcome.Clear });
  });

  it("finds the target from the branch's push remote, a name or a URL", () => {
    git(cwd, "remote", "add", "fork", "git@github.com:acme/api.git");
    const keys = (remote?: string): unknown => readPushContents({ cwd: cwd, ...(remote ? { remote: remote } : {}) }, deps).targets;
    expect(keys()).toEqual([{ repositoryKey: WEB }]);
    expect(keys("fork")).toEqual([{ repositoryKey: API }]);
    expect(keys("https://github.com/acme/api")).toEqual([{ repositoryKey: API }]);
    expect(keys("../elsewhere")).toEqual([{}]);
    git(cwd, "config", "branch.main.pushRemote", "fork");
    expect(keys()).toEqual([{ repositoryKey: API }]);
  });

  it("publishes nothing when only deleting, and throws when it cannot read the commits", () => {
    expect(readPushContents({ cwd: cwd, revisions: [] }, deps).texts).toEqual([]);
    expect(() => readPushContents({ cwd: cwd, revisions: ["missing"] }, deps)).toThrow(/no commit named missing/);
    expect(() => readPushContents({ cwd: cwd, revisions: ["--all"] }, deps)).toThrow(/no commit named/);
    expect(() => readPushContents({ cwd: cwd }, { ...deps, runGit: () => null })).toThrow(/muggle brain check --push/);
  });
});
