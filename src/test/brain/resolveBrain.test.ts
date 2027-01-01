import { execFileSync } from "child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { saveDefaultBrain, saveRepositoryBrain } from "../../brain/setting/brainStore.js";
import { findNamedPlace } from "../../brain/setting/instructionLine.js";
import { resolveBrain } from "../../brain/setting/resolveBrain.js";
import {
  BrainEditors,
  BrainKind,
  BrainResolutionStatus,
  BrainRule,
  type BrainConnection,
  type BrainResolution,
} from "../../brain/setting/types.js";

import { GIT_DIRECTORY_ALIASES } from "./git-directory-aliases.js";

const WEB = "github.com/acme/web";

describe("resolveBrain", () => {
  let root: string;
  let dataDir: string;
  let repo: string;

  const git = (...args: string[]): void => {
    execFileSync("git", args, { cwd: repo, stdio: "ignore", windowsHide: true });
  };
  const folderBrain = (name: string): BrainConnection => {
    const location = join(root, name);
    mkdirSync(location, { recursive: true });
    return { kind: BrainKind.Folder, location: location, name: name, mapPath: "MAP.md", sections: {}, editors: BrainEditors.OnlyMe };
  };
  const instruct = (text: string, fileName = "AGENTS.md"): void => writeFileSync(join(repo, fileName), text);
  const resolveHere = (namedPlace?: string, cwd = repo): BrainResolution =>
    resolveBrain({ cwd: cwd, namedPlace: namedPlace, dataDir: dataDir, homeDirectory: join(root, "home") });

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "muggle-brain-resolve-"));
    dataDir = join(root, "data");
    repo = join(root, "web");
    mkdirSync(repo);
    git("init", "-q");
    git("remote", "add", "origin", "git@github.com:acme/web.git");
  });

  it("lets each rule beat the next", () => {
    expect(resolveHere()).toEqual({ status: BrainResolutionStatus.None, rule: BrainRule.NoSetting });

    const byDefault = folderBrain("default");
    saveDefaultBrain(byDefault, dataDir);
    expect(resolveHere()).toEqual({ status: BrainResolutionStatus.Ready, rule: BrainRule.PersonalDefault, brain: byDefault });

    const byRepository = folderBrain("repository");
    saveRepositoryBrain(WEB, byRepository, dataDir);
    expect(resolveHere()).toMatchObject({ rule: BrainRule.PersonalRepository, brain: byRepository });

    expect(resolveHere("https://github.com/acme/named")).toMatchObject({
      status: BrainResolutionStatus.Ready,
      rule: BrainRule.NamedInInstructions,
      brain: { name: "named", editors: BrainEditors.Shared },
    });

    instruct("# Web\n\nMuggle Brain: https://github.com/acme/handbook\n");
    expect(resolveHere("https://github.com/acme/named")).toMatchObject({
      status: BrainResolutionStatus.Ready,
      rule: BrainRule.InstructionLine,
      brain: { kind: BrainKind.Git, location: "https://github.com/acme/handbook", name: "handbook" },
    });
  });

  it("lets a repository's none beat the default, from a linked worktree too", () => {
    saveDefaultBrain(folderBrain("default"), dataDir);
    saveRepositoryBrain(WEB, { kind: BrainKind.None }, dataDir);
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init");
    git("worktree", "add", "-q", "-b", "feature", join(root, "linked"));
    const expected = { status: BrainResolutionStatus.None, rule: BrainRule.PersonalRepository };
    expect(resolveHere()).toEqual(expected);
    expect(resolveHere(undefined, join(root, "linked"))).toEqual(expected);
  });

  it("reports a default of none, and uses the default outside a repository", () => {
    saveDefaultBrain({ kind: BrainKind.None }, dataDir);
    expect(resolveHere(undefined, root)).toEqual({ status: BrainResolutionStatus.None, rule: BrainRule.PersonalDefault });
  });

  it("holds a stranger's location until this machine has used it", () => {
    instruct("Muggle Brain: git@github.com:stranger/handbook.git", "CLAUDE.md");
    saveDefaultBrain(folderBrain("default"), dataDir);
    expect(resolveHere()).toMatchObject({
      status: BrainResolutionStatus.Unconfirmed,
      rule: BrainRule.InstructionLine,
      candidate: { location: "git@github.com:stranger/handbook.git" },
    });

    const confirmed: BrainConnection = {
      ...folderBrain("x"),
      kind: BrainKind.Git,
      location: "https://github.com/stranger/handbook",
      name: "Confirmed",
    };
    saveRepositoryBrain(WEB, confirmed, dataDir);
    expect(resolveHere()).toEqual({ status: BrainResolutionStatus.Ready, rule: BrainRule.InstructionLine, brain: confirmed });
  });

  it("lets this repository's saved choice, none included, settle an unconfirmed location", () => {
    const stranger = "https://github.com/stranger/handbook";
    const own = folderBrain("own");
    saveDefaultBrain(folderBrain("default"), dataDir);
    instruct(`Muggle Brain: ${stranger}`);
    expect(resolveHere()).toMatchObject({ status: BrainResolutionStatus.Unconfirmed, rule: BrainRule.InstructionLine });
    saveRepositoryBrain(WEB, own, dataDir);
    expect(resolveHere()).toEqual({ status: BrainResolutionStatus.Ready, rule: BrainRule.PersonalRepository, brain: own });
    saveRepositoryBrain(WEB, { kind: BrainKind.None }, dataDir);
    expect(resolveHere()).toEqual({ status: BrainResolutionStatus.None, rule: BrainRule.PersonalRepository });
    instruct("");
    expect(resolveHere(stranger)).toEqual({ status: BrainResolutionStatus.None, rule: BrainRule.PersonalRepository });
  });

  it("still lets the repository's own owner beat a saved none", () => {
    saveRepositoryBrain(WEB, { kind: BrainKind.None }, dataDir);
    instruct("Muggle Brain: https://github.com/acme/handbook");
    expect(resolveHere()).toMatchObject({ status: BrainResolutionStatus.Ready, rule: BrainRule.InstructionLine });
  });

  it("does not trust a brain connected for another repository, but offers its saved details", () => {
    const stranger = "https://github.com/stranger/handbook";
    const saved: BrainConnection = { ...folderBrain("x"), kind: BrainKind.Git, location: stranger, name: "Saved" };
    saveRepositoryBrain("github.com/stranger/app", saved, dataDir);
    instruct(`Muggle Brain: ${stranger}`);
    expect(resolveHere()).toMatchObject({ status: BrainResolutionStatus.Unconfirmed, candidate: saved });

    const elsewhere = folderBrain("elsewhere");
    saveRepositoryBrain("github.com/stranger/app", elsewhere, dataDir);
    instruct(`Muggle Brain: ${elsewhere.location}`);
    expect(resolveHere()).toMatchObject({ status: BrainResolutionStatus.Unconfirmed, candidate: elsewhere });
  });

  it("trusts the personal default only while this repository has no choice of its own", () => {
    const byDefault = folderBrain("default");
    const own = folderBrain("own");
    saveDefaultBrain(byDefault, dataDir);
    instruct(`Muggle Brain: ${byDefault.location}`);
    expect(resolveHere()).toEqual({ status: BrainResolutionStatus.Ready, rule: BrainRule.InstructionLine, brain: byDefault });
    saveRepositoryBrain(WEB, own, dataDir);
    expect(resolveHere()).toMatchObject({ rule: BrainRule.PersonalRepository, brain: own });
    saveRepositoryBrain(WEB, { kind: BrainKind.None }, dataDir);
    expect(resolveHere()).toEqual({ status: BrainResolutionStatus.None, rule: BrainRule.PersonalRepository });
  });

  it("takes saved details for a same-owner place from any entry", () => {
    const saved: BrainConnection = { ...folderBrain("x"), kind: BrainKind.Git, location: "https://github.com/acme/handbook", name: "Saved" };
    saveRepositoryBrain("github.com/acme/api", saved, dataDir);
    instruct("Muggle Brain: git@github.com:acme/handbook.git");
    expect(resolveHere()).toMatchObject({ status: BrainResolutionStatus.Ready, brain: { name: "Saved", mapPath: "MAP.md" } });
  });

  it.each(["https://gitlab.com/acme/handbook", "git@github-work:acme/handbook.git"])("does not trust the same owner name on another host: %s", (place) => {
    expect(resolveHere(place).status).toBe(BrainResolutionStatus.Unconfirmed);
  });

  it("holds an outside folder and a location it does not support, with no candidate for the latter", () => {
    instruct(`Muggle Brain: ${folderBrain("outside").location}`);
    expect(resolveHere().status).toBe(BrainResolutionStatus.Unconfirmed);
    instruct("Muggle Brain: `ext::sh -c 'touch /tmp/x'`");
    expect(resolveHere()).toEqual({
      status: BrainResolutionStatus.Unconfirmed,
      rule: BrainRule.InstructionLine,
      namedPlace: "ext::sh -c 'touch /tmp/x'",
    });
  });

  it("trusts a folder inside the repository, existing or not, but not its git directory", () => {
    instruct("Muggle Brain: ./docs/brain");
    expect(resolveHere()).toMatchObject({ status: BrainResolutionStatus.Ready, brain: { location: join(repo, "docs", "brain") } });
    for (const name of GIT_DIRECTORY_ALIASES) {
      instruct(`Muggle Brain: \`./${name}/hooks\``);
      expect(resolveHere().status, JSON.stringify(name)).toBe(BrainResolutionStatus.Unconfirmed);
    }
  });

  it("does not trust a link that leads out of the repository", () => {
    symlinkSync(folderBrain("outside").location, join(repo, "brain"), "junction");
    instruct("Muggle Brain: ./brain/notes");
    expect(resolveHere().status).toBe(BrainResolutionStatus.Unconfirmed);
  });

  it("says a missing folder is unreachable instead of moving to the next rule", () => {
    const gone = folderBrain("gone");
    saveDefaultBrain(folderBrain("default"), dataDir);
    saveRepositoryBrain(WEB, gone, dataDir);
    rmSync(gone.location, { recursive: true });
    expect(resolveHere()).toEqual({ status: BrainResolutionStatus.Unreachable, rule: BrainRule.PersonalRepository, brain: gone });
  });
});

describe("findNamedPlace", () => {
  it("reads a hostile, very long line without slowing down", () => {
    const startedAt = Date.now();
    for (const filler of ["/", "a", " ", "/ ", "`", "[", "]("]) findNamedPlace(`Muggle Brain: a${filler.repeat(200_000)} x`);
    expect(Date.now() - startedAt).toBeLessThan(1_000);
  });

  it.each([
    ["- **Muggle Brain:** `~/Acme Handbook`\r\n", "~/Acme Handbook"],
    ["**Muggle Brain**: <https://github.com/acme/handbook>", "https://github.com/acme/handbook"],
    ["muggle brain: [handbook](https://github.com/acme/handbook)", "https://github.com/acme/handbook"],
    ["Muggle Brain: ~/Acme Handbook", "~/Acme Handbook"],
    ["Muggle Brain: git@github.com:acme/handbook.git", "git@github.com:acme/handbook.git"],
  ])("reads %j", (text, place) => {
    expect(findNamedPlace(text)).toBe(place);
  });

  it.each([
    "Muggle Brain: designs and/or decisions live elsewhere",
    "Set `Muggle Brain: ~/x` to choose one",
    "```\nMuggle Brain: ~/example\n```",
    "Muggle Brain:\n~/x",
    "Muggle Brain: ...see below",
  ])("ignores %j", (text) => {
    expect(findNamedPlace(text)).toBeUndefined();
  });
});
